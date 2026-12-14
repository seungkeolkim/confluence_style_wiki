"""비밀번호 해시 (pbkdf2) — 외부 의존성 없음."""
import hashlib
import hmac
import secrets

_ITER = 240_000


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    derived_key = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), _ITER)
    return f"pbkdf2${_ITER}${salt}${derived_key.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, iters, salt_hex, derived_key_hex = stored.split("$")
        if scheme != "pbkdf2":
            return False
        derived_key = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), bytes.fromhex(salt_hex), int(iters)
        )
        return hmac.compare_digest(derived_key.hex(), derived_key_hex)
    except (ValueError, TypeError):
        return False
