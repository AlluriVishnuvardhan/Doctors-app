import sqlite3
from pathlib import Path

# Database file required by spec
DB_FILE_NAME = "clinic.db"


def get_db_connection():
    """Create and return a sqlite3 connection to clinic.db."""
    base_dir = Path(__file__).resolve().parent
    db_path = base_dir / DB_FILE_NAME

    # Ensure directory exists (should already, but safe)
    db_path.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    return conn


def _consultations_expected_columns():
    # TASK 3 schema (exact column names)
    return [
        ("consultation_id", "TEXT"),
        ("patient_id", "TEXT"),
        ("patient_name", "TEXT"),
        ("age", "TEXT"),
        ("gender", "TEXT"),
        ("phone", "TEXT"),
        ("doctor_name", "TEXT"),
        ("hospital_name", "TEXT"),
        ("department", "TEXT"),
        ("chief_complaint", "TEXT"),
        ("symptoms", "TEXT"),
        ("duration", "TEXT"),
        ("medical_history", "TEXT"),
        ("clinical_summary", "TEXT"),
        ("clinical_impression", "TEXT"),
        ("suggested_medicines", "TEXT"),
        ("transcript", "TEXT"),
        ("status", "TEXT"),
        ("consultation_date", "TEXT"),
    ]


def _table_columns(conn, table_name: str):
    cur = conn.cursor()
    cur.execute(f"PRAGMA table_info({table_name})")
    return {row["name"] for row in cur.fetchall()}


def initialize_database():
    """Create/upgrade the consultations table without deleting existing data."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()

        # Ensure table exists with the required schema.
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS consultations (
                consultation_id TEXT PRIMARY KEY,
                patient_id TEXT,
                patient_name TEXT,
                age TEXT,
                gender TEXT,
                phone TEXT,
                doctor_name TEXT,
                hospital_name TEXT,
                department TEXT,
                chief_complaint TEXT,
                symptoms TEXT,
                duration TEXT,
                medical_history TEXT,
                clinical_summary TEXT,
                clinical_impression TEXT,
                suggested_medicines TEXT,
                transcript TEXT,
                status TEXT,
                consultation_date TEXT
            )
            """
        )

        # Ensure the patients table exists (New Consultation feature).
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS patients (
                patient_id TEXT PRIMARY KEY,
                name TEXT,
                age TEXT,
                gender TEXT,
                phone TEXT,
                created_at TEXT,
                updated_at TEXT
            )
            """
        )

        # Safe migration: add missing patients columns (e.g. updated_at).
        patient_cols = _table_columns(conn, "patients")
        if "updated_at" not in patient_cols:
            cur.execute("ALTER TABLE patients ADD COLUMN updated_at TEXT")
        if "created_at" not in patient_cols:
            cur.execute("ALTER TABLE patients ADD COLUMN created_at TEXT")

        # Safe migration: add ONLY missing columns.
        existing_cols = _table_columns(conn, "consultations")
        expected_cols = _consultations_expected_columns()

        added = []
        for col_name, col_type in expected_cols:
            if col_name not in existing_cols:
                cur.execute(
                    f"ALTER TABLE consultations ADD COLUMN {col_name} {col_type}"
                )
                added.append(col_name)

        # Best-effort backfill if the old columns exist.
        # - suggested_medicines_raw -> suggested_medicines
        if "suggested_medicines_raw" in existing_cols and "suggested_medicines" in existing_cols:
            cur.execute(
                """
                UPDATE consultations
                SET suggested_medicines = COALESCE(suggested_medicines, suggested_medicines_raw)
                WHERE suggested_medicines IS NULL AND suggested_medicines_raw IS NOT NULL
                """
            )

        # - created_at -> consultation_date (if consultation_date is NULL)
        if "created_at" in existing_cols and "consultation_date" in existing_cols:
            cur.execute(
                """
                UPDATE consultations
                SET consultation_date = COALESCE(consultation_date, created_at)
                WHERE consultation_date IS NULL AND created_at IS NOT NULL
                """
            )

        # Ensure status default semantics for existing NULLs.
        if "status" in existing_cols:
            cur.execute(
                """
                UPDATE consultations
                SET status = 'Completed'
                WHERE status IS NULL
                """
            )

        conn.commit()
        return {"added_columns": added}
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def create_consultation(
    consultation_id,
    patient_id=None,
    patient_name=None,
    age=None,
    gender=None,
    phone=None,
    doctor_name=None,
    hospital_name=None,
    department=None,
    chief_complaint=None,
    symptoms=None,
    duration=None,
    medical_history=None,
    clinical_summary=None,
    clinical_impression=None,
    suggested_medicines=None,
    transcript=None,
    status=None,
    consultation_date=None,
):
    """Insert or update a single consultation record (parameterized SQL)."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            INSERT INTO consultations (
                consultation_id,
                patient_id,
                patient_name,
                age,
                gender,
                phone,
                doctor_name,
                hospital_name,
                department,
                chief_complaint,
                symptoms,
                duration,
                medical_history,
                clinical_summary,
                clinical_impression,
                suggested_medicines,
                transcript,
                status,
                consultation_date
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)

            ON CONFLICT(consultation_id) DO UPDATE SET
                patient_id=excluded.patient_id,
                patient_name=excluded.patient_name,
                age=excluded.age,
                gender=excluded.gender,
                phone=excluded.phone,
                doctor_name=excluded.doctor_name,
                hospital_name=excluded.hospital_name,
                department=excluded.department,
                chief_complaint=excluded.chief_complaint,
                symptoms=excluded.symptoms,
                duration=excluded.duration,
                medical_history=excluded.medical_history,
                clinical_summary=excluded.clinical_summary,
                clinical_impression=excluded.clinical_impression,
                suggested_medicines=excluded.suggested_medicines,
                transcript=excluded.transcript,
                status=excluded.status,
                consultation_date=excluded.consultation_date
            """,
            (
                consultation_id,
                patient_id,
                patient_name,
                age,
                gender,
                phone,
                doctor_name,
                hospital_name,
                department,
                chief_complaint,
                symptoms,
                duration,
                medical_history,
                clinical_summary,
                clinical_impression,
                suggested_medicines,
                transcript,
                status,
                consultation_date,
            ),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_all_consultations():
    """Return all consultations ordered by consultation_date DESC."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT *
            FROM consultations
            ORDER BY consultation_date DESC
            """
        )
        rows = cur.fetchall()
        return [dict(row) for row in rows]
    finally:
        conn.close()


def delete_consultation(consultation_id):
    """Delete a consultation by consultation_id."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            DELETE FROM consultations WHERE consultation_id = ?
            """,
            (consultation_id,),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# ─── Patient helpers (New Consultation feature) ──────────────────────────────
def create_patient(patient_id, name, age, gender, phone, created_at=None):
    """Insert a single patient record (parameterized SQL)."""
    import datetime
    if created_at is None:
        created_at = datetime.datetime.now().isoformat()
    updated_at = created_at
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            INSERT INTO patients (patient_id, name, age, gender, phone, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (patient_id, name, age, gender, phone, created_at, updated_at),
        )
        conn.commit()
        return True
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_patient_by_id(patient_id):
    """Return a single patient by patient_id, or None."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT * FROM patients WHERE patient_id = ?
            """,
            (patient_id,),
        )
        row = cur.fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def get_patient_by_phone(phone):
    """Return a single patient by exact phone number, or None."""
    if not phone:
        return None
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT * FROM patients WHERE TRIM(phone) = TRIM(?)
            """,
            (phone,),
        )
        row = cur.fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def _normalize_phone(value):
    """Keep only digits from a phone number (e.g. '987-654 3210' -> '9876543210')."""
    if not value:
        return ""
    return "".join(ch for ch in str(value) if ch.isdigit())


def search_patients(query, limit=50):
    """EMR-style patient search with prioritised ranking.

    Matching rules:
      - Patient ID   : exact match first, then prefix ("starts with"). No contains.
      - Patient Name : case-insensitive exact, then starts-with, then contains.
      - Phone Number : only 10-digit input -> exact full match;
                       only 4 or 5-digit input -> match last 4/5 digits of stored number.
                       Inputs of 1-3 or 6-9 digits never match on phone.
                       No arbitrary substring matching on phone.

    Ranking (lowest number = highest priority):
      1. Exact Patient ID
      2. Prefix Patient ID
      3. Exact Phone Number
      4. Last 4/5 digits Phone Number
      5. Exact Patient Name
      6. Starts-with Patient Name
      7. Contains Patient Name

    Multiple patients matching the same criteria (e.g. same last 4/5 digits) are
    all returned so the caller can let the user choose.
    """
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT * FROM patients")
        rows = cur.fetchall()
        patients = [dict(row) for row in rows]

        q = (query or "").strip()
        if not q:
            return []

        q_lower = q.lower()
        digits = _normalize_phone(q)
        digits_len = len(digits)

        # Classify the phone query.
        # - 10 digits -> exact full phone match
        # - 4 or 5 digits -> match stored number's last 4/5 digits
        # - otherwise -> no phone matching
        phone_exact = digits if digits_len == 10 else None
        phone_tail = digits if digits_len in (4, 5) else None

        results = []
        for p in patients:
            pid = (p.get("patient_id") or "")
            name = (p.get("name") or "")
            phone = _normalize_phone(p.get("phone"))

            pid_lower = pid.lower()
            name_lower = name.lower()

            rank = None

            # 1. Exact Patient ID
            if pid_lower == q_lower:
                rank = 1
            # 2. Prefix Patient ID
            elif pid_lower.startswith(q_lower):
                rank = 2
            # 3. Exact Phone Number (10-digit input)
            elif phone_exact is not None and phone == phone_exact:
                rank = 3
            # 4. Last 4/5 digits Phone Number (4/5-digit input)
            elif phone_tail is not None and phone.endswith(phone_tail):
                rank = 4
            # 5. Exact Patient Name
            elif name_lower == q_lower:
                rank = 5
            # 6. Starts-with Patient Name
            elif name_lower.startswith(q_lower):
                rank = 6
            # 7. Contains Patient Name
            elif q_lower in name_lower:
                rank = 7

            if rank is not None:
                results.append((rank, name_lower, p))

        # Sort by rank, then by name for stable, predictable ordering.
        results.sort(key=lambda item: (item[0], item[1]))

        return [p for _, _, p in results[:limit]]
    finally:
        conn.close()


def get_all_patients():
    """Return all patients ordered by created_at DESC (newest first)."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT * FROM patients
            ORDER BY created_at DESC, patient_id DESC
            """
        )
        rows = cur.fetchall()
        return [dict(row) for row in rows]
    finally:
        conn.close()


def update_patient(patient_id, name, age, gender, phone, updated_at=None):
    """Update mutable patient fields (name/age/gender/phone). Patient ID never changes."""
    import datetime
    if updated_at is None:
        updated_at = datetime.datetime.now().isoformat()
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            UPDATE patients
            SET name = ?, age = ?, gender = ?, phone = ?, updated_at = ?
            WHERE patient_id = ?
            """,
            (name, age, gender, phone, updated_at, patient_id),
        )
        conn.commit()
        return cur.rowcount or 0
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def delete_patient(patient_id):
    """Delete a patient by patient_id."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            DELETE FROM patients WHERE patient_id = ?
            """,
            (patient_id,),
        )
        conn.commit()
        return cur.rowcount or 0
    finally:
        conn.close()


def get_patient_consultation_stats(patient_id, patient_name=None):
    """Return {total_consultations, last_visit} computed from the consultations table.

    Consultations are matched to a patient strictly by patient_id (never by name),
    so Total Consultations reflects the true number of saved consultation records
    for that patient. All values are computed dynamically — nothing is stored in
    the patients table.
    """
    conn = get_db_connection()
    try:
        cur = conn.cursor()

        cur.execute(
            """
            SELECT COUNT(*) AS total, MAX(consultation_date) AS last_visit
            FROM consultations
            WHERE patient_id = ?
            """,
            (patient_id,),
        )
        row = cur.fetchone()

        if not row:
            return {"total_consultations": 0, "last_visit": None}
        return {
            "total_consultations": row["total"] or 0,
            "last_visit": row["last_visit"],
        }
    finally:
        conn.close()


def update_patient_timestamp(patient_id, timestamp=None):
    """Touch a patient's updated_at (e.g., after a consultation is saved)."""
    import datetime
    if timestamp is None:
        timestamp = datetime.datetime.now().isoformat()
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            UPDATE patients SET updated_at = ? WHERE patient_id = ?
            """,
            (timestamp, patient_id),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
