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
        ("patient_name", "TEXT"),
        ("age", "TEXT"),
        ("gender", "TEXT"),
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
                patient_name TEXT,
                age TEXT,
                gender TEXT,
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
    patient_name,
    age,
    gender,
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
):
    """Insert or update a single consultation record (parameterized SQL)."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            INSERT INTO consultations (
                consultation_id,
                patient_name,
                age,
                gender,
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
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)

            ON CONFLICT(consultation_id) DO UPDATE SET
                patient_name=excluded.patient_name,
                age=excluded.age,
                gender=excluded.gender,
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
                patient_name,
                age,
                gender,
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



