import { saveBlob } from '../common/ui';
import { summarize, useRegister, type Entry } from './entries';
import { UNCLASSIFIED } from '../../shared/decisionTypes.ts';

const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
async function request(file?: File) {
  const { rows } = useRegister.getState();
  const response = await fetch('/api/excel/' + (file ? 'read' : 'write'), {
    method: 'POST',
    headers: { 'X-Nuqta': '1', 'Content-Type': file ? xlsx : 'application/json' },
    body:
      file ??
      JSON.stringify(
        rows.map((row) => [...row.values, row.signature || '', row.seconds || '', row.imageId || '']),
      ),
  });
  if (!response.ok) {
    const info = await response.json().catch(() => ({}));
    throw Error(info.error || 'تعذّر الوصول إلى خدمة Excel. أعد تشغيل البرنامج.');
  }
  return response;
}
export async function importWorkbook(file: File) {
  if (!/\.xlsx$/i.test(file.name)) throw Error('اختر ملفًا بامتداد .xlsx');
  if (file.size > 32 * 1024 * 1024) throw Error('حجم السجل يتجاوز 32 ميغابايت.');
  const data: string[][] = await (await request(file)).json();
  if (!data.length) throw Error('لا يحتوي هذا السجل على بيانات.');
  const previous: Entry[] = data.map((values) => ({
    values: values.slice(0, 7),
    signature: values[7],
    seconds: values[8],
    imageId: values[9],
    prior: true,
    notes: values[4] === UNCLASSIFIED ? ['راجع نوع المقرر غير المصنف.'] : [],
    linked: false,
  }));
  const fingerprints = new Set(previous.map((r) => r.signature?.split(':')[1]).filter(Boolean));
  let { rows } = useRegister.getState();
  const repeats = new Set(
    rows.filter((row) => row.signature && fingerprints.has(row.signature.split(':')[1])),
  );
  if (
    repeats.size &&
    confirm(
      'يتضمن السجل المرفق ' +
        repeats.size +
        ' صفحة مطابقة لصفوف جديدة. الاحتفاظ بالسابق وحذف النسخ الجديدة المطابقة؟',
    )
  ) {
    rows = rows.filter((row) => !repeats.has(row));
  }
  useRegister.setState({
    rows: [...previous, ...rows],
    imported: file.name + ' · ' + previous.length + ' صف',
  });
  const covered = previous.filter((row) => row.signature).length;
  return (
    'تم إدراج الصفوف السابقة. ' +
    covered +
    ' صفًا مزوّدًا ببصمة. ' +
    (covered < previous.length
      ? 'توجد صفوف بلا بصمة. سننبهك لتطابق رقم القرار وتاريخ التحرير بعد القراءة.'
      : '')
  );
}
export async function exportWorkbook() {
  const response = await request();
  const { rows } = useRegister.getState();
  const archived = response.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const name = archived
    ? decodeURIComponent(archived)
    : 'سجل المقررات ' + new Date().toISOString().slice(0, 10) + '.xlsx';
  saveBlob(await response.blob(), name);
  useRegister.setState({ dirty: false });
  const count = summarize(rows).filter((r) => r.notes.length).length;
  return (
    'بدأ تنزيل نسخة تضمّ ' +
    rows.length +
    ' صف.' +
    (count ? ' تتضمّن ' + count + ' صف للمراجعة.' : '') +
    (archived ? ' حُفظت نسخة مطابقة على الخادم.' : '')
  );
}
