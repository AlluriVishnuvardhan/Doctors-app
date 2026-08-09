import sqlite3
import datetime
from pathlib import Path

from werkzeug.security import generate_password_hash, check_password_hash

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
    # TASK 3 schema (exact column names) + auth ownership columns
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
        ("created_by_user_id", "TEXT"),
        ("doctor_role", "TEXT"),
        ("specialization", "TEXT"),
        ("updated_at", "TEXT"),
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


# ─── Users & Audit (Authentication Feature) ─────────────────────────────────
USERS_EXPECTED_COLUMNS = [
    ("user_id", "TEXT"),
    ("full_name", "TEXT"),
    ("email", "TEXT"),
    ("password_hash", "TEXT"),
    ("role", "TEXT"),
    ("specialization", "TEXT"),
    ("phone", "TEXT"),
    ("status", "TEXT"),
    ("created_at", "TEXT"),
    ("updated_at", "TEXT"),
    ("last_login", "TEXT"),
]


def initialize_users_database():
    """Create/upgrade the users and audit_log tables. Seeds default users if empty."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()

        # Users table
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                user_id TEXT PRIMARY KEY,
                full_name TEXT,
                email TEXT UNIQUE,
                password_hash TEXT,
                role TEXT,
                specialization TEXT,
                phone TEXT,
                status TEXT,
                created_at TEXT,
                updated_at TEXT,
                last_login TEXT
            )
            """
        )

        # Audit log table
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS audit_log (
                log_id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT,
                user TEXT,
                role TEXT,
                module TEXT,
                action TEXT,
                details TEXT,
                ip_address TEXT
            )
            """
        )

        # Safe migration: add missing users columns
        user_cols = _table_columns(conn, "users")
        for col_name, col_type in USERS_EXPECTED_COLUMNS:
            if col_name not in user_cols:
                cur.execute(f"ALTER TABLE users ADD COLUMN {col_name} {col_type}")

        # Backfill existing consultations to default doctor (Dr. Default)
        doctor = get_user_by_email("doctor@clinic.com")
        if doctor:
            cur.execute(
                """
                UPDATE consultations
                SET
                    created_by_user_id = COALESCE(created_by_user_id, ?),
                    doctor_role = COALESCE(doctor_role, ?),
                    specialization = COALESCE(specialization, ?),
                    updated_at = COALESCE(updated_at, consultation_date)
                WHERE created_by_user_id IS NULL
                """,
                (doctor["user_id"], doctor["role"], doctor.get("specialization") or "General Physician"),
            )

        conn.commit()
        return True
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def seed_default_users():
    """Create default users only if the users table is empty."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) AS c FROM users")
        count = cur.fetchone()["c"] or 0
        if count > 0:
            return False

        now = datetime.datetime.now().isoformat()
        defaults = [
            {
                "user_id": "USR-0001",
                "full_name": "Dr. Default",
                "email": "doctor@clinic.com",
                "password_hash": generate_password_hash("Doctor@123"),
                "role": "Doctor",
                "specialization": "General Physician",
                "phone": "",
            },
            {
                "user_id": "USR-0002",
                "full_name": "Administrator",
                "email": "admin@clinic.com",
                "password_hash": generate_password_hash("Admin@123"),
                "role": "Administrator",
                "specialization": "System Administrator",
                "phone": "",
            },
            {
                "user_id": "USR-0003",
                "full_name": "Receptionist",
                "email": "reception@clinic.com",
                "password_hash": generate_password_hash("Reception@123"),
                "role": "Receptionist",
                "specialization": "Front Desk",
                "phone": "",
            },
        ]

        for u in defaults:
            cur.execute(
                """
                INSERT INTO users (user_id, full_name, email, password_hash, role, specialization, phone, status, created_at, updated_at, last_login)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
                """,
                (
                    u["user_id"],
                    u["full_name"],
                    u["email"],
                    u["password_hash"],
                    u["role"],
                    u["specialization"],
                    u["phone"],
                    "Active",
                    now,
                    now,
                ),
            )

        conn.commit()
        return True
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def count_users():
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) AS c FROM users")
        return cur.fetchone()["c"] or 0
    finally:
        conn.close()


def get_user_by_email(email):
    if not email:
        return None
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT * FROM users WHERE LOWER(email) = LOWER(?)", (email,))
        row = cur.fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def get_user_by_id(user_id):
    if not user_id:
        return None
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT * FROM users WHERE user_id = ?", (user_id,))
        row = cur.fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def get_all_users():
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT * FROM users ORDER BY created_at ASC, user_id ASC")
        return [dict(row) for row in cur.fetchall()]
    finally:
        conn.close()


def _next_user_seq():
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) AS c FROM users")
        return (cur.fetchone()["c"] or 0) + 1
    finally:
        conn.close()


def create_user(full_name, email, password, role, specialization, phone="", user_id=None):
    now = datetime.datetime.now().isoformat()
    if not user_id:
        user_id = f"USR-{str(_next_user_seq()).zfill(4)}"
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            INSERT INTO users (user_id, full_name, email, password_hash, role, specialization, phone, status, created_at, updated_at, last_login)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
            """,
            (
                user_id,
                full_name,
                email,
                generate_password_hash(password),
                role,
                specialization,
                phone,
                "Active",
                now,
                now,
            ),
        )
        conn.commit()
        return get_user_by_id(user_id)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def update_user(user_id, full_name=None, email=None, role=None, specialization=None, phone=None, status=None):
    now = datetime.datetime.now().isoformat()
    existing = get_user_by_id(user_id)
    if not existing:
        return None
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            UPDATE users
            SET full_name = ?, email = ?, role = ?, specialization = ?, phone = ?, status = ?, updated_at = ?
            WHERE user_id = ?
            """,
            (
                full_name if full_name is not None else existing["full_name"],
                email if email is not None else existing["email"],
                role if role is not None else existing["role"],
                specialization if specialization is not None else existing["specialization"],
                phone if phone is not None else existing["phone"],
                status if status is not None else existing["status"],
                now,
                user_id,
            ),
        )
        conn.commit()
        return get_user_by_id(user_id)
    finally:
        conn.close()


def delete_user(user_id):
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("DELETE FROM users WHERE user_id = ?", (user_id,))
        conn.commit()
        return cur.rowcount or 0
    finally:
        conn.close()


def set_user_status(user_id, status):
    return update_user(user_id, status=status)


def reset_user_password(user_id, new_password):
    now = datetime.datetime.now().isoformat()
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            "UPDATE users SET password_hash = ?, updated_at = ? WHERE user_id = ?",
            (generate_password_hash(new_password), now, user_id),
        )
        conn.commit()
        return cur.rowcount or 0
    finally:
        conn.close()


def update_last_login(user_id):
    now = datetime.datetime.now().isoformat()
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("UPDATE users SET last_login = ? WHERE user_id = ?", (now, user_id))
        conn.commit()
    finally:
        conn.close()


def change_password(user_id, new_password):
    return reset_user_password(user_id, new_password)


# ─── Audit helpers ──────────────────────────────────────────────────────────
def add_audit_log(module, action, user="", role="", details="", ip_address=""):
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            INSERT INTO audit_log (timestamp, user, role, module, action, details, ip_address)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                datetime.datetime.now().isoformat(),
                user,
                role,
                module,
                action,
                details,
                ip_address,
            ),
        )
        conn.commit()
        return True
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_audit_logs(limit=200):
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT * FROM audit_log
            ORDER BY timestamp DESC, log_id DESC
            LIMIT ?
            """,
            (limit,),
        )
        return [dict(row) for row in cur.fetchall()]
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
    created_by_user_id=None,
    doctor_role=None,
    specialization=None,
    updated_at=None,
):
    """Insert or update a single consultation record (parameterized SQL)."""
    if updated_at is None:
        updated_at = consultation_date or datetime.datetime.now().isoformat()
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
                consultation_date,
                created_by_user_id,
                doctor_role,
                specialization,
                updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)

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
                consultation_date=excluded.consultation_date,
                created_by_user_id=excluded.created_by_user_id,
                doctor_role=excluded.doctor_role,
                specialization=excluded.specialization,
                updated_at=excluded.updated_at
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
                created_by_user_id,
                doctor_role,
                specialization,
                updated_at,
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
