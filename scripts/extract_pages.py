#!/usr/bin/env python3
"""Extract embedded scanned page images from RSMSSB exam PDFs.

These PDFs have no text layer -- each page is a scanned image embedded
either as raw JPEG2000 (JPXDecode) or zlib-compressed JPEG
(FlateDecode wrapping DCTDecode). This script pulls the raw image
bytes straight out of the PDF byte stream (stdlib only: re + zlib)
so no external PDF/OCR tooling is required. `sips` (macOS builtin)
is used afterwards to convert the extracted images to PNG.
"""
import re
import sys
import zlib
from pathlib import Path

MIN_IMAGE_SIZE = 2000  # skip small QR/logo watermark images


def find_stream_headers(data):
    """Yield (header_bytes, stream_start_offset) for every `stream` marker."""
    for m in re.finditer(rb"stream\r?\n", data):
        window_start = max(0, m.start() - 400)
        header = data[window_start:m.start()]
        yield header, m.end()


def extract_question_paper(pdf_path, out_dir):
    data = pdf_path.read_bytes()
    out_dir.mkdir(parents=True, exist_ok=True)
    count = 0
    for header, start in find_stream_headers(data):
        length_matches = list(re.finditer(rb"/Length (\d+)", header))
        if not length_matches:
            continue
        length = int(length_matches[-1].group(1))
        if length < MIN_IMAGE_SIZE:
            continue
        raw = data[start:start + length]

        if b"/Filter/JPXDecode" in header or b"/Filter /JPXDecode" in header:
            count += 1
            (out_dir / f"img_{count:02d}.jp2").write_bytes(raw)
        elif b"/Filter [/FlateDecode /DCTDecode]" in header:
            try:
                jpg = zlib.decompress(raw)
            except zlib.error:
                continue
            count += 1
            (out_dir / f"img_{count:02d}.jpg").write_bytes(jpg)
    return count


def extract_answer_key(pdf_path, out_path):
    data = pdf_path.read_bytes()
    start = data.find(b"\xff\xd8\xff")
    end = data.rfind(b"\xff\xd9") + 2
    if start == -1 or end < start:
        raise ValueError(f"No JPEG found in {pdf_path}")
    out_path.write_bytes(data[start:end])


def main():
    attachments = Path(sys.argv[1])
    out_root = Path(sys.argv[2])

    papers = {
        "bci-1": "BCI-2022-I Paper.pdf",
        "bci-2": "BCI-2022-II Paper.pdf",
        "sci-1": "SCI-2022-I Paper.pdf",
        "sci-2": "SCI-2022-II Paper.pdf",
    }
    keys = {
        "bci-1": "BCI-2022-I Paper Answer Key.pdf",
        "bci-2": "BCI-2022-II Paper Answer Key.pdf",
        "sci-1": "SCI-2022-I Paper Answer Key.pdf",
        "sci-2": "SCI-2022-II Paper Answer Key.pdf",
    }

    for paper_id, filename in papers.items():
        n = extract_question_paper(attachments / filename, out_root / paper_id)
        print(f"{paper_id}: extracted {n} page images")

    for paper_id, filename in keys.items():
        out_path = out_root / f"{paper_id}_key.jpg"
        extract_answer_key(attachments / filename, out_path)
        print(f"{paper_id}: extracted answer key image")


if __name__ == "__main__":
    main()
