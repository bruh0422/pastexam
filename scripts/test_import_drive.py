from __future__ import annotations

import json
from pathlib import Path
from PIL import Image

from import_local_drive import (
    build_display_name,
    infer_academic_year,
    infer_archive_type,
    merge_images_to_pdf,
    scan_drive_root,
    upload_manifest,
)


def test_year_and_type_inference():
    # Filename ROC year overrides outer folder ROC year
    assert infer_academic_year(["108", "期中考"], "101-期中考1", 2024) == 2012
    assert infer_academic_year(["數位電子學考古題", "2009", "期中"], "98", 2024) == 2009
    assert infer_academic_year(["110", "雙周測驗"], "C程式設計實習雙周測驗1028 (1)", 2024) == 2021
    assert infer_academic_year(["期中"], "data_mid1811_and_sol", 2024) == 2018

    # Leaf directory / filename beats outer directory
    assert infer_archive_type(["109", "小考", "期中考"], "") == "midterm"
    assert infer_archive_type(["109"], "109C實驗期期末考") == "final"
    assert infer_archive_type(["小考", "102 Quiz", "新增資料夾 (2)"], "20140625(Final)") == "final"
    assert infer_archive_type(["112", "1109_B123040020"], "C程式設計實習雙周測驗1109") == "quiz"
    assert infer_archive_type(["108", "實作課", "106"], "106C語言程式實驗_mid2 (1)") == "midterm"
    assert infer_archive_type(["108", "實作課", "106"], "106C語言程式實驗_mid2(ENG) (1)") == "midterm"
    assert build_display_name("Midterm1 (2)", ["113"], "midterm") == "Midterm1"
    assert build_display_name("106C語言程式實驗_mid2(ENG) (1)", ["108", "實作課"], "midterm") == "106C語言程式實驗_mid2(ENG)"


def test_scan_filters_exams_dedups_and_merges_images(tmp_path: Path):
    course_dir = tmp_path / "大一上 Freshman Fall Semester" / "離散"
    (course_dir / "上課PPT").mkdir(parents=True)
    (course_dir / "上課PPT" / "week1.pdf").write_bytes(b"%PDF-1.4\nslide\n")

    # Textbook / slide / syllabus / C++ data files should be skipped; keep 實作課
    (course_dir / "discrete_and_combinatorial_mathematics_5th_ed.pdf").write_bytes(b"%PDF-1.4\nbook\n")
    (course_dir / "06a_Vector_STDWM.pdf").write_bytes(b"%PDF-1.4\nslide\n")
    (course_dir / "Syllabus_1112CPP.pdf").write_bytes(b"%PDF-1.4\nsyllabus\n")
    practice_dir = tmp_path / "大一上 Freshman Fall Semester" / "C程（一） 舊課程" / "108" / "實作課" / "106"
    practice_dir.mkdir(parents=True)
    (practice_dir / "106C語言程式實驗_mid2 (1).pdf").write_bytes(b"%PDF-1.4\nmid2\n")

    cpp2_dir = tmp_path / "大一下 Freshman Spring Semester" / "C程（二）" / "C程2023"
    (cpp2_dir / "C程 課本習題輸出範例").mkdir(parents=True)
    (cpp2_dir / "C程 課本習題輸出範例" / "CH6_01_data.txt").write_text("1 2 3\n", encoding="utf-8")
    (cpp2_dir / "C程 課本習題輸出範例" / "t1.txt").write_text("abc\n", encoding="utf-8")
    (cpp2_dir / "C程實驗2" / "12_0518").mkdir(parents=True)
    (cpp2_dir / "C程實驗2" / "12_0518" / "ans_seq1.txt").write_text("42\n", encoding="utf-8")
    (cpp2_dir / "CH6_01_data.txt").write_text("1 2 3\n", encoding="utf-8")
    (cpp2_dir / "t1.txt").write_text("abc\n", encoding="utf-8")
    (cpp2_dir / "ans_seq1.txt").write_text("42\n", encoding="utf-8")

    # Student submission should be skipped, but teacher quiz inside _B123040020 kept!
    c_dir = tmp_path / "大一上 Freshman Fall Semester" / "C程實驗" / "112" / "1109_B123040020"
    c_dir.mkdir(parents=True)
    (c_dir / "B123040020_1.c").write_text("int main(){}", encoding="utf-8")
    (c_dir / "C程式設計實習雙周測驗1109.pdf").write_bytes(b"%PDF-1.4\nquiz\n")

    # Duplicate PDF in two places -> deduplicated
    mid_dir = course_dir / "期中考古"
    mid_dir.mkdir(parents=True)
    (mid_dir / "115.pdf").write_bytes(b"%PDF-1.4\nsame-content\n")
    other_dir = course_dir / "115" / "期中"
    other_dir.mkdir(parents=True)
    (other_dir / "期中.pdf").write_bytes(b"%PDF-1.4\nsame-content\n")

    # Exam images folder -> single merge_images_pdf action
    img_dir = course_dir / "期中考古" / "110期中"
    img_dir.mkdir(parents=True)
    for i in (10, 2, 1):
        Image.new("RGB", (40, 40), color=(i * 10, 20, 30)).save(img_dir / f"{i}.jpg")

    # Exam .txt note (0-byte uses filename as content)
    (course_dir / "第1題詳解看課本例題.txt").write_text("", encoding="utf-8")

    manifest = scan_drive_root(
        tmp_path,
        categories={"freshman_fall", "freshman_spring"},
        only_exams=True,
    )
    items = manifest["items"]
    actions = [it["action"] for it in items]
    assert actions.count("upload_file") == 3  # 1109 quiz + 1 deduped 115 midterm + 106 mid2
    assert actions.count("merge_images_pdf") == 1
    assert actions.count("course_message") == 1
    assert all(it["subject"] != "C程(二)" for it in items)
    mid2 = next(it for it in items if "mid2" in it.get("filename", ""))
    assert mid2["archive_type"] == "midterm"
    assert mid2["filename"] == "106C語言程式實驗_mid2"

    img_item = next(it for it in items if it["action"] == "merge_images_pdf")
    assert [Path(p).name for p in img_item["source_paths"]] == ["1.jpg", "2.jpg", "10.jpg"]

    out_pdf = tmp_path / "merged.pdf"
    merge_images_to_pdf([Path(p) for p in img_item["source_paths"]], out_pdf)
    assert out_pdf.read_bytes().startswith(b"%PDF-")


def test_upload_resumable_state_skips_uploaded(tmp_path: Path):
    state_path = tmp_path / "state.json"
    state_path.write_text(
        json.dumps({"uploaded": {"item-1": {"status": "uploaded"}}, "failed": {}}),
        encoding="utf-8",
    )
    manifest = {
        "items": [
            {
                "id": "item-1",
                "action": "upload_file",
                "category": "freshman_fall",
                "subject": "離散",
                "archive_type": "midterm",
                "academic_year": 2024,
                "filename": "113 期中",
                "upload_ext": "pdf",
            }
        ]
    }
    res = upload_manifest(
        manifest=manifest,
        base_url="https://example.invalid",
        state_path=state_path,
        username="admin",
        password="pw",
        dry_run=True,
    )
    assert res["skipped"] == 1
