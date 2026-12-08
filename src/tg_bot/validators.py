import re

from pydantic import EmailStr, TypeAdapter, ValidationError

email_adapter = TypeAdapter(EmailStr)


def validate_phone(phone: str | None) -> str | None:
    if not isinstance(phone, str):
        return None

    normalized = re.sub(r"[\s()-]", "", phone)
    if re.fullmatch(r"\+[1-9][0-9]{7,14}", normalized):
        return normalized
    return None


def validate_email(email: str | None) -> str | None:
    if email is None:
        return None

    try:
        return email_adapter.validate_python(email.strip())
    except ValidationError:
        return None
