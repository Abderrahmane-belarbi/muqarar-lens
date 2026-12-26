"""One local OBB worker. Read length-prefixed PNGs and emit one JSON line per page."""

import hashlib
import json
import math
import os
import struct
import sys
from contextlib import redirect_stdout
from pathlib import Path

RUNTIME = Path(__file__).resolve().parents[1] / "ocr-runtime"
WEIGHTS = RUNTIME / "decisions-04.pt"
CHECKSUM = "d7fa4f3a7d085e92762b13b522edd324677bd3ee60e038e962147ce253ef4ad4"
# Keep the training IDs stable. In the UI, article_2 includes all subsequent articles.
FIELDS = ["decision_number", "issue_date", "title", "article_1", "article_2"]

# Configure CPU libraries before importing them. Only protocol messages belong on stdout.
os.environ.update(
    YOLO_OFFLINE="true",
    YOLO_AUTOINSTALL="false",
    YOLO_CONFIG_DIR=str(RUNTIME / ".config"),
    MPLCONFIGDIR=str(RUNTIME / ".cache" / "mpl"),
    MPLBACKEND="Agg",
    OMP_NUM_THREADS="3",
    OPENBLAS_NUM_THREADS="1",
    MKL_NUM_THREADS="3",
    POLARS_MAX_THREADS="1",
    OPENCV_IO_MAX_IMAGE_PIXELS="2450000",
)


def plausible(field: int, box: list[float]) -> bool:
    left, top, right, bottom = box
    width, height = right - left, bottom - top
    center = (top + bottom) / 2
    if field == 0:
        return center < 0.44 and 0.016 < width < 0.26 and 0.007 < height < 0.12
    if field == 1:
        return (center < 0.44 or center > 0.62) and 0.035 < width < 0.35 and 0.007 < height < 0.12
    if field == 2:
        return center < 0.45 and width > 0.05 and 0.007 < height < 0.2
    return center > 0.40 and width > 0.26 and 0.01 < height < 0.38


def upright(xywhr, shape):
    """Use the axis closest to the text baseline even if YOLO swapped the axes."""
    height, width = shape[:2]
    x, y, a, b, angle = xywhr
    turns = math.floor((angle + math.pi / 4) / (math.pi / 2))
    angle -= turns * math.pi / 2
    if turns % 2:
        a, b = b, a
    dx, dy = a / (2 * width), b / (2 * height)
    cx, cy = x / width, y / height
    return [cx - dx, cy - dy, cx + dx, cy + dy], [cx, cy, a / width, b / height, angle]


def select_candidate(field: int, candidates: list):
    if not candidates:
        return None
    if field == 1:
        # Prefer the date near the signature if its confidence is sufficient.
        lower = [item for item in candidates if item[1][1] > 0.6 and item[0] >= 0.42]
        candidates = lower or candidates

    score, box, oriented = max(candidates)
    ambiguous = any(
        prob >= score - 0.14 and abs((other[0] + other[2]) - (box[0] + box[2])) > 0.14
        for prob, other, _ in candidates
    )
    return dict(obb=oriented, confidence=round(score, 4), uncertain=ambiguous or score < 0.45)


def locate(model, image):
    groups = [[] for _ in FIELDS]

    def infer(frame, size):
        prediction = model.predict(
            frame, imgsz=size, conf=0.16, iou=0.5, max_det=25, device="cpu",
            verbose=False, save=False, augment=False,
        )[0].obb
        for label, score, raw in zip(
            prediction.cls.tolist(), prediction.conf.tolist(), prediction.xywhr.tolist()
        ):
            box, oriented = upright(raw, frame.shape)
            field = int(label)
            if plausible(field, box) and (field < 3 or score >= 0.25):
                groups[field].append((score, box, oriented))

    infer(image, 704)
    # Reserve a higher resolution contrast pass for difficult scans only.
    if any(groups) and any(not group or max(group)[0] < 0.32 for group in groups[:4]):
        low = min(165, float(np.percentile(image[::6, ::6, 1], 1)))
        levels = (np.arange(256, dtype=np.float32) - low) * (255 / (250 - low))
        infer(cv2.LUT(image, np.clip(levels, 0, 255).astype("uint8")), 832)
    return [select_candidate(field, group) for field, group in enumerate(groups)]


def read_pages(stream):
    while len(header := stream.read(4)) == 4:
        size = struct.unpack(">I", header)[0]
        if not 32 <= size <= 12 * 1024 * 1024:
            return
        payload = stream.read(size)
        if len(payload) != size:
            return
        yield payload


def run():
    with WEIGHTS.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != CHECKSUM:
            raise ValueError("Unexpected decisions-04 checkpoint")
    torch.set_num_threads(3)
    torch.set_num_interop_threads(1)
    cv2.setNumThreads(1)
    model = YOLO(str(WEIGHTS))
    if model.task != "obb" or [model.names[i] for i in range(len(FIELDS))] != FIELDS:
        raise ValueError("Incompatible YOLO classes")
    if "--check" in sys.argv:
        locate(model, np.full((640, 448, 3), 255, np.uint8))
        print("YOLO11 Small OBB ready (5 classes)")
        return

    for payload in read_pages(sys.stdin.buffer):
        try:
            image = cv2.imdecode(np.frombuffer(payload, dtype=np.uint8), cv2.IMREAD_COLOR)
            if image is None:
                raise ValueError("Invalid image")
            result = dict(model="decisions-04", fields=locate(model, image))
        except Exception as error:
            print(type(error).__name__, file=sys.stderr)
            result = dict(error="detection failed")
        print(json.dumps(result, allow_nan=False), file=sys.__stdout__, flush=True)


if __name__ == "__main__":
    with redirect_stdout(sys.stderr):
        import cv2
        import numpy as np
        import torch
        from ultralytics import YOLO

        run()
