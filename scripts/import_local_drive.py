# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "httpx>=0.28.0",
#   "pillow>=11.0.0",
# ]
# ///
"""CLI importer to scan, convert, and upload PastExam archives from a local Google Drive mount."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx
from PIL import Image, ImageOps

DEFAULT_DRIVE_ROOT = Path(
    r"G:\.shortcut-targets-by-id\1A6cTDwvMXvfZe18Nu2_hdiuk6JDemqf5\中山資工考古"
)
DEFAULT_BASE_URL = "https://cse-pastexam.nsysu.club"
MAX_UPLOAD_BYTES = 25 * 1024 * 1024
IMAGE_PDF_TARGET_BYTES = 24 * 1024 * 1024

CATEGORY_PREFIX_MAP: list[tuple[str, str]] = [
    ("大一上", "freshman_fall"),
    ("大一下", "freshman_spring"),
    ("大二上", "sophomore_fall"),
    ("大二下", "sophomore_spring"),
    ("大三上", "junior_fall"),
    ("大三下", "junior_spring"),
    ("大四上", "senior_fall"),
    ("大四下", "senior_spring"),
    ("碩班", "graduate"),
    ("選修", "elective"),
]

DIRECT_UPLOAD_EXTS = {".pdf", ".docx", ".zip", ".ppt", ".pptx"}
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}

PRUNED_EXAM_DIR_RE = re.compile(
    r"^(?:hw\d*|homework|作業|上課ppt|.*onlyppt.*|上課簡報|簡報|ppt|slides?|"
    r"課本|textbook|講義|教材|題目|練習|project|final\s*project|課程內容|"
    r"code|測資|.*課本習題.*|實驗|實驗課|c程實驗\d+|實習\d+.*|\.vscode|output|rewriting|study_debug)$",
    re.IGNORECASE,
)

PRUNED_HW_KEEP_DIR_RE = re.compile(
    r"^(?:上課ppt|.*onlyppt.*|上課簡報|簡報|ppt|slides?|課本|textbook|講義|教材|"
    r"課程內容|code|\.vscode|output|rewriting|study_debug)$",
    re.IGNORECASE,
)

NON_EXAM_EXTS = {
    ".c",
    ".cpp",
    ".h",
    ".exe",
    ".o",
    ".rar",
    ".json",
    ".log",
    ".dev",
    ".layout",
    ".win",
    ".ppt",
    ".pptx",
    ".pptm",
    ".mp4",
    ".mov",
    ".m4a",
    ".ini",
    ".tmp",
    ".ds_store",
}

STUDENT_FILE_RE = re.compile(r"b\d{9}", re.IGNORECASE)
COPY_SUFFIX_RE = re.compile(r"(?:\.(?:cpp|h|c)\s*)?的副本$", re.IGNORECASE)
MATERIAL_NAME_RE = re.compile(
    r"(?:^(?:ch\d+|introchap|introee|power|compiler|\d+[a-z]?_[a-z0-9_]+_stdwm)"
    r"|outline|syllabus|savitch|grimaldi|discrete_and_combinatorial|solutions?-?manual"
    r"|all\s*formula|formula|筆記|重點題目|abs(?:olue|olute)[_-]?c)",
    re.IGNORECASE,
)
DATA_TXT_RE = re.compile(
    r"^(?:\d+|input\d*|answer|trueanswer|myanswer|result|sorted|test|date|phone|"
    r"gcd|stack|student|students|courses|coordinate|exercise\d*|.*_grade|"
    r"q\d+|makefile.*|merge|seq\d+.*|explain|books|hello|output.*|"
    r"ch\d+.*|data(?:\b|_).*|t\d+|ans_.*|.*_data|.*_list)$",
    re.IGNORECASE,
)
SKIP_GDOC_RE = re.compile(
    r"(?:課本|有些code可能有錯|大莊太強啦|請大家好好愛護|哪個人才把考古全刪了|答應我|readme)",
    re.IGNORECASE,
)

TYPE_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("final", re.compile(r"(?:期末|final|(?<![a-z])fin(?:\d|(?![a-z])))", re.IGNORECASE)),
    (
        "midterm",
        re.compile(
            r"(?:期中|midterm|(?<![a-z])mid(?:[-_\s]?\d|term|(?![a-z]))|(?<![a-z])exam\s*[123](?![a-z]))",
            re.IGNORECASE,
        ),
    ),
    ("quiz", re.compile(r"(?:小考|quiz|雙[週周]測驗|隨堂考)", re.IGNORECASE)),
    ("homework", re.compile(r"(?:作業|homework|(?<![a-z])hw\d*(?![a-z]))", re.IGNORECASE)),
]

ANSWER_RE = re.compile(
    r"(?:詳解|解答|答案|(?<![a-z])ans(?![a-z])|(?<![a-z])sol(?:ution)?(?![a-z]))",
    re.IGNORECASE,
)
EXPLICIT_YEAR_RE = re.compile(r"(?<!\d)(20[0-2]\d|1[01]\d|9\d)(?!\d)")
COMPACT_YY_RE = re.compile(r"(?<![a-z])(?:mid|fin|quiz)(\d{2})(?:\d{2})(?!\d)", re.IGNORECASE)


def normalize_text(value: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", value)).strip()


def natural_sort_key(text: str) -> list[Any]:
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r"(\d+)", text)]


def resolve_category_key(dir_name: str) -> str | None:
    clean = normalize_text(dir_name)
    for prefix, key in CATEGORY_PREFIX_MAP:
        if clean.startswith(prefix):
            return key
    return None


def parse_year_token(token: str) -> int:
    num = int(token)
    return num if num >= 2000 else num + 1911


def extract_year_from_text(text: str) -> int | None:
    clean = normalize_text(text)
    m = EXPLICIT_YEAR_RE.search(clean)
    if m:
        return parse_year_token(m.group(1))
    m_compact = COMPACT_YY_RE.search(clean)
    if m_compact:
        yy = int(m_compact.group(1))
        if 10 <= yy <= 35:
            return 2000 + yy
    return None


def infer_academic_year(
    rel_parts: list[str], filename: str, mtime_year: int
) -> int:
    if filename:
        yr = extract_year_from_text(filename)
        if yr is not None:
            return yr
    for part in reversed(rel_parts):
        yr = extract_year_from_text(part)
        if yr is not None:
            return yr
    return mtime_year


def infer_archive_type(
    rel_parts: list[str], filename: str = "", default: str = "other"
) -> str:
    candidates = ([filename] if filename else []) + list(reversed(rel_parts))
    for segment in candidates:
        clean = normalize_text(segment)
        if not clean:
            continue
        for type_key, pattern in TYPE_PATTERNS:
            if pattern.search(clean):
                return type_key
    return default


def infer_has_answers(rel_parts: list[str], filename: str = "") -> bool:
    combined = " ".join([filename, *rel_parts])
    return bool(ANSWER_RE.search(normalize_text(combined)))


def is_pdf_magic(path: Path) -> bool:
    try:
        with path.open("rb") as f:
            head = f.read(1024)
        return b"%PDF-" in head
    except OSError:
        return False


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


def should_skip_dir(dir_name: str, only_exams: bool, include_homework: bool) -> bool:
    clean = normalize_text(dir_name)
    if not clean or clean.startswith("."):
        return True
    if only_exams:
        pattern = PRUNED_HW_KEEP_DIR_RE if include_homework else PRUNED_EXAM_DIR_RE
        return bool(pattern.match(clean))
    return False


def should_skip_non_exam_file(
    file_path: Path, rel_parts: list[str], only_exams: bool, include_homework: bool
) -> str | None:
    name = file_path.name
    stem = file_path.stem
    ext = file_path.suffix.lower()

    if name.startswith(".") or COPY_SUFFIX_RE.search(name):
        return "hidden_or_copy"
    if STUDENT_FILE_RE.search(name):
        return "student_file"
    if name.lower() == "makefile":
        return "makefile"
    if ext in NON_EXAM_EXTS:
        if include_homework and ext in {".ppt", ".pptx"}:
            return None
        return f"excluded_ext:{ext}"
    if ext == ".txt":
        if DATA_TXT_RE.match(normalize_text(stem)):
            return "data_txt"
        return None
    if ext == ".gdoc":
        if SKIP_GDOC_RE.search(normalize_text(stem)):
            return "non_exam_gdoc"
        return None
    if only_exams and MATERIAL_NAME_RE.search(normalize_text(name)):
        if not include_homework:
            return "material_or_textbook"
    if ext in IMAGE_EXTS or ext in DIRECT_UPLOAD_EXTS:
        return None
    if ext == "" and file_path.is_file():
        if is_pdf_magic(file_path):
            return None
        return "unknown_extensionless"
    return f"unsupported_ext:{ext or '(none)'}"


def build_display_name(
    raw_stem: str, rel_parts: list[str], archive_type: str, is_image_bundle: bool = False
) -> str:
    type_label_map = {
        "midterm": "期中考",
        "final": "期末考",
        "quiz": "小考",
        "homework": "作業",
        "material": "教材",
        "other": "考卷",
    }
    clean_stem = re.sub(r"\s*\(\d+\)$", "", normalize_text(raw_stem)).strip()
    if not is_image_bundle and clean_stem:
        if re.fullmatch(r"\d+(?:-\d+)?", clean_stem):
            return f"{clean_stem} {type_label_map.get(archive_type, '考卷')}"
        return clean_stem[:80]

    # Image bundle: build readable label from non-generic folder segments
    useful = [
        normalize_text(p)
        for p in rel_parts
        if normalize_text(p) and not normalize_text(p).startswith("新增資料夾")
    ]
    if useful:
        joined = " ".join(useful[-2:]) if len(useful) >= 2 else useful[-1]
        if re.fullmatch(r"\d+", joined):
            return f"{joined} {type_label_map.get(archive_type, '考卷')}"
        return joined[:80]
    return type_label_map.get(archive_type, "考卷")


def image_group_key(image_name: str, folder_has_mixed_quizzes: bool) -> str:
    if folder_has_mixed_quizzes:
        m = re.match(r"^(q\d+)[-_]", image_name, re.IGNORECASE)
        if m:
            return m.group(1).upper()
    return "__ALL__"


def resolve_txt_note_content(path: Path) -> str:
    text = ""
    try:
        raw = path.read_bytes()
        for enc in ("utf-8", "utf-8-sig", "cp950"):
            try:
                text = raw.decode(enc).replace("\r\n", "\n").strip()
                break
            except UnicodeDecodeError:
                continue
    except OSError:
        text = ""
    if not text:
        text = normalize_text(path.stem)
    return text[:5000]


def read_gdoc_id(path: Path) -> str | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        doc_id = data.get("doc_id") or data.get("resource_id")
        return str(doc_id).strip() if doc_id else None
    except Exception:
        return None


def dedup_and_append_items(
    raw_items: list[dict[str, Any]], skipped: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Deduplicate per-(category, subject) without hashing unique-sized remote files."""
    by_bucket: dict[tuple[str, str, str, Any], list[dict[str, Any]]] = defaultdict(list)
    for item in raw_items:
        action = item["action"]
        if action == "upload_file":
            sig: Any = item["size_bytes"]
        elif action == "merge_images_pdf":
            sig = tuple(item.get("_image_sizes") or ())
        elif action == "export_gdoc_pdf":
            sig = item["gdoc_id"]
        else:
            sig = item.get("sha256")
        by_bucket[(item["category"], item["subject"], action, sig)].append(item)

    result: list[dict[str, Any]] = []
    seen_digests: set[tuple[str, str, str, str]] = set()
    for item in raw_items:
        item.pop("_image_sizes", None)
        action = item["action"]
        sig_key = (
            item["category"],
            item["subject"],
            action,
            item["size_bytes"]
            if action == "upload_file"
            else tuple(Path(p).stat().st_size for p in item.get("source_paths", []))
            if action == "merge_images_pdf"
            else item.get("gdoc_id")
            if action == "export_gdoc_pdf"
            else item.get("sha256"),
        )
        siblings = by_bucket[sig_key]
        if len(siblings) == 1:
            result.append(item)
            continue

        if action == "upload_file":
            digest = sha256_file(Path(item["source_path"]))
        elif action == "merge_images_pdf":
            digest = hashlib.sha256(
                "|".join(sha256_file(Path(p)) for p in item["source_paths"]).encode("utf-8")
            ).hexdigest()
        else:
            digest = str(sig_key[3])

        dedup_key = (item["category"], item["subject"], action, digest)
        if dedup_key in seen_digests:
            skipped.append(
                {
                    "category": item["category"],
                    "subject": item["subject"],
                    "path": item["relative_path"],
                    "reason": "duplicate_image_bundle"
                    if action == "merge_images_pdf"
                    else "duplicate_content",
                }
            )
            continue
        seen_digests.add(dedup_key)
        item["sha256"] = digest
        result.append(item)
    return result


def scan_drive_root(
    root: Path,
    categories: set[str] | None = None,
    course_filter: str | None = None,
    only_exams: bool = True,
    include_homework: bool = False,
) -> dict[str, Any]:
    if not root.exists():
        raise FileNotFoundError(f"Drive root not found: {root}")

    raw_items: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []

    for cat_dir in sorted(root.iterdir(), key=lambda p: natural_sort_key(p.name)):
        if not cat_dir.is_dir():
            continue
        category_key = resolve_category_key(cat_dir.name)
        if not category_key:
            continue
        if categories and category_key not in categories:
            continue

        for course_dir in sorted(cat_dir.iterdir(), key=lambda p: natural_sort_key(p.name)):
            if not course_dir.is_dir():
                continue
            subject = normalize_text(course_dir.name)
            if course_filter and course_filter not in subject:
                continue

            print(f"Scanning [{category_key}] {subject}...", flush=True)
            stack: list[Path] = [course_dir]
            dir_buckets: list[tuple[list[str], list[Path]]] = []
            while stack:
                current_dir = stack.pop()
                rel_parts = list(current_dir.relative_to(course_dir).parts)
                try:
                    entries = sorted(
                        current_dir.iterdir(),
                        key=lambda p: (bool(re.search(r"\s*\(\d+\)$", p.stem)), natural_sort_key(p.name)),
                    )
                except OSError as exc:
                    skipped.append(
                        {"category": category_key, "subject": subject, "path": str(current_dir), "reason": str(exc)}
                    )
                    continue

                files_in_dir: list[Path] = []
                subdirs: list[Path] = []
                for entry in entries:
                    if entry.is_dir():
                        if should_skip_dir(entry.name, only_exams=only_exams, include_homework=include_homework):
                            skipped.append(
                                {
                                    "category": category_key,
                                    "subject": subject,
                                    "path": str(entry.relative_to(root)),
                                    "reason": "pruned_dir",
                                }
                            )
                            continue
                        subdirs.append(entry)
                    elif entry.is_file():
                        files_in_dir.append(entry)

                if files_in_dir:
                    dir_buckets.append((rel_parts, files_in_dir))
                for sd in reversed(subdirs):
                    stack.append(sd)

            for rel_parts, files_in_dir in dir_buckets:
                sibling_doc_stems = {
                    normalize_text(f.stem).lower()
                    for f in files_in_dir
                    if f.suffix.lower() in {".pdf", ".docx"}
                }

                image_files: list[Path] = []
                for f in files_in_dir:
                    reason = should_skip_non_exam_file(
                        f, rel_parts, only_exams=only_exams, include_homework=include_homework
                    )
                    if reason:
                        skipped.append(
                            {
                                "category": category_key,
                                "subject": subject,
                                "path": str(f.relative_to(root)),
                                "reason": reason,
                            }
                        )
                        continue

                    ext = f.suffix.lower()
                    stat = f.stat()
                    mtime_year = datetime.fromtimestamp(stat.st_mtime).year
                    rel_str = str(f.relative_to(root))
                    path_id = hashlib.sha256(rel_str.encode("utf-8")).hexdigest()[:16]

                    if ext in IMAGE_EXTS:
                        image_files.append(f)
                        continue

                    if ext == ".txt":
                        content = resolve_txt_note_content(f)
                        title = normalize_text(f.stem)[:80] or None
                        digest = hashlib.sha256(f"{title or ''}\n{content}".encode("utf-8")).hexdigest()
                        raw_items.append(
                            {
                                "id": f"msg:{digest[:16]}:{category_key}:{subject}",
                                "action": "course_message",
                                "category": category_key,
                                "subject": subject,
                                "title": title,
                                "content": content,
                                "source_path": str(f),
                                "relative_path": rel_str,
                                "sha256": digest,
                            }
                        )
                        continue

                    if ext == ".gdoc":
                        if normalize_text(f.stem).lower() in sibling_doc_stems:
                            skipped.append(
                                {
                                    "category": category_key,
                                    "subject": subject,
                                    "path": rel_str,
                                    "reason": "gdoc_has_pdf_sibling",
                                }
                            )
                            continue
                        doc_id = read_gdoc_id(f)
                        if not doc_id:
                            skipped.append(
                                {
                                    "category": category_key,
                                    "subject": subject,
                                    "path": rel_str,
                                    "reason": "gdoc_missing_doc_id",
                                }
                            )
                            continue
                        archive_type = infer_archive_type(rel_parts, f.stem)
                        if only_exams and archive_type == "homework" and not include_homework:
                            skipped.append(
                                {
                                    "category": category_key,
                                    "subject": subject,
                                    "path": rel_str,
                                    "reason": "homework_excluded",
                                }
                            )
                            continue
                        year = infer_academic_year(rel_parts, f.stem, mtime_year)
                        has_answers = infer_has_answers(rel_parts, f.stem)
                        display_name = build_display_name(f.stem, rel_parts, archive_type)
                        raw_items.append(
                            {
                                "id": f"gdoc:{doc_id}",
                                "action": "export_gdoc_pdf",
                                "gdoc_id": doc_id,
                                "category": category_key,
                                "subject": subject,
                                "professor": "未知教授",
                                "archive_type": archive_type,
                                "has_answers": has_answers,
                                "academic_year": year,
                                "filename": display_name,
                                "upload_ext": "pdf",
                                "source_path": str(f),
                                "relative_path": rel_str,
                                "size_bytes": stat.st_size,
                            }
                        )
                        continue

                    # Direct file (.pdf, .docx, .zip, .ppt, .pptx, or extensionless PDF)
                    upload_ext = ext.lstrip(".") if ext else "pdf"
                    if upload_ext not in {"pdf", "docx", "ppt", "pptx", "zip"}:
                        skipped.append(
                            {
                                "category": category_key,
                                "subject": subject,
                                "path": rel_str,
                                "reason": f"unsupported_upload_ext:{upload_ext}",
                            }
                        )
                        continue

                    size = stat.st_size
                    if size == 0:
                        skipped.append(
                            {
                                "category": category_key,
                                "subject": subject,
                                "path": rel_str,
                                "reason": "empty_file",
                            }
                        )
                        continue
                    if size > MAX_UPLOAD_BYTES:
                        skipped.append(
                            {
                                "category": category_key,
                                "subject": subject,
                                "path": rel_str,
                                "reason": f"exceeds_25mb:{size}",
                            }
                        )
                        continue

                    archive_type = infer_archive_type(rel_parts, f.stem)
                    if only_exams and archive_type == "homework" and not include_homework:
                        skipped.append(
                            {
                                "category": category_key,
                                "subject": subject,
                                "path": rel_str,
                                "reason": "homework_excluded",
                            }
                        )
                        continue

                    year = infer_academic_year(rel_parts, f.stem, mtime_year)
                    has_answers = infer_has_answers(rel_parts, f.stem)
                    display_name = build_display_name(f.stem, rel_parts, archive_type)
                    raw_items.append(
                        {
                            "id": f"file:{path_id}:{category_key}:{subject}",
                            "action": "upload_file",
                            "category": category_key,
                            "subject": subject,
                            "professor": "未知教授",
                            "archive_type": archive_type,
                            "has_answers": has_answers,
                            "academic_year": year,
                            "filename": display_name,
                            "upload_ext": upload_ext,
                            "source_path": str(f),
                            "relative_path": rel_str,
                            "size_bytes": size,
                        }
                    )

                # Bundle exam images in this folder into multi-page PDF(s)
                if image_files:
                    has_q_prefixes = len(
                        {
                            m.group(1).upper()
                            for img in image_files
                            if (m := re.match(r"^(q\d+)[-_]", img.name, re.IGNORECASE))
                        }
                    ) > 1
                    groups: dict[str, list[Path]] = defaultdict(list)
                    for img in image_files:
                        groups[image_group_key(img.name, has_q_prefixes)].append(img)

                    for group_label, group_imgs in sorted(groups.items()):
                        ordered = sorted(group_imgs, key=lambda p: natural_sort_key(p.name))
                        bundle_rel = str(ordered[0].parent.relative_to(root))
                        if group_label != "__ALL__":
                            bundle_rel = f"{bundle_rel}/{group_label}"
                        bundle_id = hashlib.sha256(bundle_rel.encode("utf-8")).hexdigest()[:16]

                        sub_parts = [*rel_parts, group_label] if group_label != "__ALL__" else rel_parts
                        archive_type = infer_archive_type(sub_parts, "")
                        if only_exams and archive_type == "homework" and not include_homework:
                            skipped.append(
                                {
                                    "category": category_key,
                                    "subject": subject,
                                    "path": bundle_rel,
                                    "reason": "homework_excluded",
                                }
                            )
                            continue

                        mtime_year = datetime.fromtimestamp(ordered[0].stat().st_mtime).year
                        year = infer_academic_year(sub_parts, "", mtime_year)
                        has_answers = infer_has_answers(sub_parts, "")
                        display_name = build_display_name(
                            group_label if group_label != "__ALL__" else "",
                            sub_parts,
                            archive_type,
                            is_image_bundle=True,
                        )
                        raw_items.append(
                            {
                                "id": f"imgs:{bundle_id}:{category_key}:{subject}",
                                "action": "merge_images_pdf",
                                "category": category_key,
                                "subject": subject,
                                "professor": "未知教授",
                                "archive_type": archive_type,
                                "has_answers": has_answers,
                                "academic_year": year,
                                "filename": display_name,
                                "upload_ext": "pdf",
                                "source_paths": [str(p) for p in ordered],
                                "relative_path": bundle_rel,
                                "image_count": len(ordered),
                                "_image_sizes": [p.stat().st_size for p in ordered],
                            }
                        )

    items = dedup_and_append_items(raw_items, skipped)
    return {
        "generated_at": datetime.now().astimezone().isoformat(),
        "root": str(root),
        "only_exams": only_exams,
        "include_homework": include_homework,
        "items": items,
        "skipped": skipped,
    }


def merge_images_to_pdf(
    image_paths: list[Path], out_pdf: Path, max_bytes: int = IMAGE_PDF_TARGET_BYTES
) -> Path:
    """Convert and merge natural-sorted images into a single PDF <= max_bytes."""
    for max_dim in (None, 2200, 1600, 1200):
        pil_images: list[Image.Image] = []
        try:
            for img_path in image_paths:
                with Image.open(img_path) as raw:
                    img = ImageOps.exif_transpose(raw)
                    if img.mode != "RGB":
                        img = img.convert("RGB")
                    if max_dim is not None and max(img.size) > max_dim:
                        img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
                    pil_images.append(img.copy())
            if not pil_images:
                raise ValueError("No images to merge")
            first, rest = pil_images[0], pil_images[1:]
            first.save(out_pdf, "PDF", resolution=150.0, save_all=True, append_images=rest)
        finally:
            for im in pil_images:
                im.close()

        if out_pdf.stat().st_size <= max_bytes:
            return out_pdf

    raise ValueError(f"Merged PDF exceeds {max_bytes} bytes even after downscaling: {out_pdf.name}")


def print_summary(manifest: dict[str, Any]) -> None:
    items = manifest.get("items", [])
    skipped = manifest.get("skipped", [])
    by_course: dict[tuple[str, str], dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for item in items:
        by_course[(item["category"], item["subject"])][item["action"]] += 1

    print(f"Manifest generated at: {manifest.get('generated_at')}")
    print(f"Total upload/import items: {len(items)} | Skipped entries: {len(skipped)}")
    print("-" * 72)
    for (cat, subj), counts in sorted(by_course.items()):
        detail = ", ".join(f"{k}={v}" for k, v in sorted(counts.items()))
        print(f"  [{cat}] {subj}: {detail}")

    skip_counts: dict[str, int] = defaultdict(int)
    for s in skipped:
        skip_counts[s.get("reason", "unknown")] += 1
    if skip_counts:
        print("-" * 72)
        print("Skip summary:")
        for reason, cnt in sorted(skip_counts.items(), key=lambda x: -x[1]):
            print(f"  {reason}: {cnt}")


def load_credentials(
    username: str | None, password: str | None, repo_root: Path
) -> tuple[str, str]:
    resolved_user = username or os.environ.get("PASTEXAM_USERNAME")
    resolved_pass = password or os.environ.get("PASTEXAM_PASSWORD")

    if not resolved_user and (repo_root / "wrangler.toml").exists():
        text = (repo_root / "wrangler.toml").read_text(encoding="utf-8")
        m = re.search(r'^\s*DEFAULT_ADMIN_NAME\s*=\s*"([^"]+)"', text, re.MULTILINE)
        if m:
            resolved_user = m.group(1)

    if (not resolved_user or not resolved_pass) and (repo_root / ".dev.vars").exists():
        for line in (repo_root / ".dev.vars").read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k, v = k.strip(), v.strip()
            if k == "DEFAULT_ADMIN_NAME" and not resolved_user:
                resolved_user = v
            elif k == "DEFAULT_ADMIN_PASSWORD" and not resolved_pass:
                resolved_pass = v

    if not resolved_user or not resolved_pass:
        raise RuntimeError(
            "Missing admin credentials. Pass --username/--password or set PASTEXAM_USERNAME/PASTEXAM_PASSWORD."
        )
    return resolved_user, resolved_pass


def upload_manifest(
    manifest: dict[str, Any],
    base_url: str,
    state_path: Path,
    username: str,
    password: str,
    dry_run: bool = False,
    categories: set[str] | None = None,
    course_filter: str | None = None,
) -> dict[str, Any]:
    state: dict[str, Any] = {"uploaded": {}, "failed": {}}
    if state_path.exists():
        state = json.loads(state_path.read_text(encoding="utf-8"))

    target_items = [
        item
        for item in manifest.get("items", [])
        if (not categories or item["category"] in categories)
        and (not course_filter or course_filter in item["subject"])
    ]

    if dry_run:
        print(f"[DRY RUN] Would process {len(target_items)} items toward {base_url}")
        for idx, item in enumerate(target_items, start=1):
            tag = "ALREADY_IN_STATE" if item["id"] in state["uploaded"] else item["action"]
            extra = (
                f"{item.get('archive_type')} | {item.get('academic_year')} | "
                f"{item.get('filename')}.{item.get('upload_ext', 'pdf')}"
                if item["action"] != "course_message"
                else f"note: {item.get('title') or '(untitled)'}"
            )
            print(f"  {idx:03d}. [{tag}] [{item['category']}] {item['subject']} -> {extra}")
        return {"uploaded": 0, "skipped": len(target_items), "failed": 0}

    base = base_url.rstrip("/")
    uploaded_now = 0
    skipped_now = 0
    failed_now = 0

    with httpx.Client(base_url=base, timeout=120.0, follow_redirects=True) as client:
        login_res = client.post(
            "/api/auth/login", json={"username": username, "password": password}
        )
        login_res.raise_for_status()
        token = login_res.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        course_id_map: dict[tuple[str, str], int] = {}

        def refresh_course_id_map() -> None:
            courses_res = client.get("/api/courses", headers=headers)
            courses_res.raise_for_status()
            course_id_map.clear()
            for cat_key, course_list in courses_res.json().items():
                for c_obj in course_list or []:
                    course_id_map[(cat_key, normalize_text(c_obj["name"]))] = int(c_obj["id"])

        # Cache existing courses & archives/messages to stay idempotent
        refresh_course_id_map()

        existing_archives_cache: dict[int, set[tuple[str, int, str]]] = {}
        existing_messages_cache: dict[int, set[tuple[str | None, str]]] = {}

        def get_existing_archives(cid: int) -> set[tuple[str, int, str]]:
            if cid not in existing_archives_cache:
                r = client.get(f"/api/courses/{cid}/archives", headers=headers)
                r.raise_for_status()
                existing_archives_cache[cid] = {
                    (
                        normalize_text(a["name"]),
                        int(a["academic_year"]),
                        str(a["archive_type"]).lower(),
                    )
                    for a in r.json()
                }
            return existing_archives_cache[cid]

        def get_existing_messages(cid: int) -> set[tuple[str | None, str]]:
            if cid not in existing_messages_cache:
                r = client.get(f"/api/courses/{cid}/messages", headers=headers)
                r.raise_for_status()
                existing_messages_cache[cid] = {
                    (m.get("title"), m["content"]) for m in r.json()
                }
            return existing_messages_cache[cid]

        state_path.parent.mkdir(parents=True, exist_ok=True)
        total = len(target_items)
        for idx, item in enumerate(target_items, start=1):
            item_id = item["id"]
            if item_id in state["uploaded"]:
                skipped_now += 1
                continue

            cat_key = item["category"]
            subj = item["subject"]
            cid = course_id_map.get((cat_key, subj))

            try:
                if item["action"] == "course_message":
                    if cid is None:
                        refresh_course_id_map()
                        cid = course_id_map.get((cat_key, subj))
                    if cid is None:
                        c_res = client.post(
                            "/api/courses/admin/courses",
                            headers=headers,
                            json={"name": subj, "category": cat_key},
                        )
                        c_res.raise_for_status()
                        cid = int(c_res.json()["id"])
                        course_id_map[(cat_key, subj)] = cid
                    existing_msgs = get_existing_messages(cid)
                    sig = (item.get("title"), item["content"])
                    if sig in existing_msgs:
                        state["uploaded"][item_id] = {"status": "exists", "course_id": cid}
                        skipped_now += 1
                    else:
                        msg_res = client.post(
                            f"/api/courses/{cid}/messages",
                            headers=headers,
                            json={"title": item.get("title"), "content": item["content"]},
                        )
                        msg_res.raise_for_status()
                        existing_msgs.add(sig)
                        state["uploaded"][item_id] = {
                            "status": "created_message",
                            "message_id": msg_res.json().get("id"),
                        }
                        uploaded_now += 1
                    state["failed"].pop(item_id, None)
                    print(f"[{idx}/{total}] MSG OK: [{cat_key}] {subj} - {item.get('title') or '(note)'}")
                    state_path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
                    continue

                # File upload actions
                if cid is not None:
                    arch_sig = (
                        normalize_text(item["filename"]),
                        int(item["academic_year"]),
                        str(item["archive_type"]).lower(),
                    )
                    if arch_sig in get_existing_archives(cid):
                        state["uploaded"][item_id] = {"status": "exists", "course_id": cid}
                        skipped_now += 1
                        state_path.write_text(
                            json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8"
                        )
                        continue

                with tempfile.TemporaryDirectory() as tmpdir:
                    tmp_path = Path(tmpdir)
                    if item["action"] == "upload_file":
                        src = Path(item["source_path"])
                        upload_ext = item["upload_ext"]
                        file_bytes = src.read_bytes()
                        upload_filename = f"{item['filename']}.{upload_ext}"
                    elif item["action"] == "merge_images_pdf":
                        out_pdf = tmp_path / "merged.pdf"
                        merge_images_to_pdf([Path(p) for p in item["source_paths"]], out_pdf)
                        file_bytes = out_pdf.read_bytes()
                        upload_filename = f"{item['filename']}.pdf"
                    elif item["action"] == "export_gdoc_pdf":
                        out_pdf = tmp_path / "exported.pdf"
                        subprocess.run(
                            [
                                "gdrive",
                                "readonly",
                                "export",
                                item["gdoc_id"],
                                str(out_pdf),
                                "--format",
                                "pdf",
                            ],
                            check=True,
                            capture_output=True,
                            text=True,
                        )
                        file_bytes = out_pdf.read_bytes()
                        upload_filename = f"{item['filename']}.pdf"
                    else:
                        raise ValueError(f"Unknown action: {item['action']}")

                    form_data = {
                        "subject": subj,
                        "category": cat_key,
                        "professor": item.get("professor") or "未知教授",
                        "archive_type": item["archive_type"],
                        "has_answers": "true" if item.get("has_answers") else "false",
                        "filename": item["filename"],
                        "academic_year": str(item["academic_year"]),
                    }
                    up_res = client.post(
                        "/api/archives/upload",
                        headers=headers,
                        data=form_data,
                        files={"file": (upload_filename, file_bytes)},
                    )
                    up_res.raise_for_status()
                    up_json = up_res.json()
                    if cid is not None:
                        existing_archives_cache.setdefault(cid, set()).add(
                            (
                                normalize_text(item["filename"]),
                                int(item["academic_year"]),
                                str(item["archive_type"]).lower(),
                            )
                        )
                    state["uploaded"][item_id] = {
                        "status": "uploaded",
                        "archive_id": up_json.get("archive", {}).get("id"),
                        "subject": subj,
                        "filename": upload_filename,
                    }
                    state["failed"].pop(item_id, None)
                    uploaded_now += 1
                    print(
                        f"[{idx}/{total}] UPLOAD OK: [{cat_key}] {subj} | "
                        f"{item['academic_year']} | {item['archive_type']} | {upload_filename}"
                    )
            except Exception as exc:
                failed_now += 1
                err_msg = str(exc)
                if isinstance(exc, httpx.HTTPStatusError):
                    err_msg = f"HTTP {exc.response.status_code}: {exc.response.text[:300]}"
                state["failed"][item_id] = {
                    "subject": subj,
                    "path": item.get("relative_path"),
                    "error": err_msg,
                }
                print(f"[{idx}/{total}] FAILED: [{cat_key}] {subj} ({item.get('relative_path')}) -> {err_msg}", file=sys.stderr)

            state_path.write_text(
                json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8"
            )

    return {"uploaded": uploaded_now, "skipped": skipped_now, "failed": failed_now}


def main() -> int:
    parser = argparse.ArgumentParser(description="Import local Google Drive pastexam files via PastExam API")
    sub = parser.add_subparsers(dest="command", required=True)

    p_scan = sub.add_parser("scan", help="Scan local Google Drive folder into manifest JSON")
    p_scan.add_argument("--root", type=Path, default=DEFAULT_DRIVE_ROOT)
    p_scan.add_argument("--categories", help="Comma-separated category keys (e.g. freshman_fall,freshman_spring)")
    p_scan.add_argument("--course", help="Substring filter for course name")
    p_scan.add_argument("--only-exams", action="store_true", default=True)
    p_scan.add_argument("--include-all", action="store_true", help="Include materials/slides/homework instead of only exams")
    p_scan.add_argument("--include-homework", action="store_true", help="Also include homework files/folders")
    p_scan.add_argument("--out", type=Path, default=Path("import-data/manifest.json"))

    p_sum = sub.add_parser("summary", help="Print manifest summary")
    p_sum.add_argument("--manifest", type=Path, default=Path("import-data/manifest.json"))

    p_up = sub.add_parser("upload", help="Upload manifest items to PastExam Worker")
    p_up.add_argument("--manifest", type=Path, default=Path("import-data/manifest.json"))
    p_up.add_argument("--state", type=Path, default=Path("import-data/state.json"))
    p_up.add_argument("--base-url", default=DEFAULT_BASE_URL)
    p_up.add_argument("--categories", help="Comma-separated category keys")
    p_up.add_argument("--course", help="Substring filter for course name")
    p_up.add_argument("--username")
    p_up.add_argument("--password")
    p_up.add_argument("--dry-run", action="store_true")

    args = parser.parse_args()
    if args.command == "scan":
        cats = {c.strip() for c in args.categories.split(",") if c.strip()} if args.categories else None
        only_exams = False if args.include_all else args.only_exams
        manifest = scan_drive_root(
            root=args.root,
            categories=cats,
            course_filter=args.course,
            only_exams=only_exams,
            include_homework=args.include_homework,
        )
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Wrote manifest to {args.out}")
        print_summary(manifest)
        return 0

    if args.command == "summary":
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
        print_summary(manifest)
        return 0

    if args.command == "upload":
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
        cats = {c.strip() for c in args.categories.split(",") if c.strip()} if args.categories else None
        if args.dry_run:
            upload_manifest(
                manifest=manifest,
                base_url=args.base_url,
                state_path=args.state,
                username="",
                password="",
                dry_run=True,
                categories=cats,
                course_filter=args.course,
            )
            return 0
        user, pw = load_credentials(args.username, args.password, Path.cwd())
        res = upload_manifest(
            manifest=manifest,
            base_url=args.base_url,
            state_path=args.state,
            username=user,
            password=pw,
            dry_run=False,
            categories=cats,
            course_filter=args.course,
        )
        print(f"Upload complete: {res}")
        return 1 if res["failed"] > 0 else 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
