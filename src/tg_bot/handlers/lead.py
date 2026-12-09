from aiogram import Router, F
from aiogram.types import Message
from aiogram.fsm.context import FSMContext
import httpx
from src.tg_bot.services.lead_service import create_lead
from src.tg_bot.handlers.start import LeadForm
from src.tg_bot.keyboards.reply import phone_request_keyboard, remove_keyboard
from src.tg_bot.validators import validate_email, validate_phone

router = Router()

@router.message(LeadForm.waiting_name, F.text)
async def handle_name(message: Message, state: FSMContext):
    name = (message.text or "").strip()
    if not name:
        await message.answer("Введите ваше имя:")
        return

    await state.update_data(name=name)
    await state.set_state(LeadForm.waiting_phone)
    await message.answer(
        "Введите ваш номер телефона:",
        reply_markup=phone_request_keyboard()  # показываем кнопку
    )


@router.message(LeadForm.waiting_phone, F.contact)  # F.contact — юзер нажал кнопку
async def handle_phone_contact(message: Message, state: FSMContext):
    phone = message.contact.phone_number.strip()
    if not phone.startswith("+"):
        phone = "+" + phone
    await _process_phone(message, state, phone)


@router.message(LeadForm.waiting_phone, F.text)  # юзер ввёл вручную
async def handle_phone_text(message: Message, state: FSMContext):
    await _process_phone(message, state, message.text)


async def _process_phone(message: Message, state: FSMContext, phone: str | None):
    normalized_phone = validate_phone(phone)
    if normalized_phone is None:
        await message.answer(
            "Введите номер в международном формате, например +79991234567:",
            reply_markup=phone_request_keyboard()
        )
        return

    await state.update_data(phone=normalized_phone)
    await state.set_state(LeadForm.waiting_email)
    await message.answer("Введите ваш email:", reply_markup=remove_keyboard())


@router.message(LeadForm.waiting_email, F.text)
async def handle_email(message: Message, state: FSMContext):
    data = await state.get_data()
    invite_token = data.get("invite_token")
    if not isinstance(invite_token, str) or not invite_token.strip():
        await message.answer(
            "Приглашение не найдено. Откройте ссылку от менеджера.",
            reply_markup=remove_keyboard(),
        )
        return

    name = data.get("name")
    phone = validate_phone(data.get("phone"))
    if not isinstance(name, str) or not name.strip() or phone is None:
        await message.answer(
            "Данные анкеты неполные. Отправьте /start, чтобы заполнить её заново.",
            reply_markup=remove_keyboard(),
        )
        return

    email = validate_email(message.text)
    if email is None:
        await message.answer("Введите корректный email:", reply_markup=remove_keyboard())
        return

    try:
        result = await create_lead(
            invite_token=invite_token,
            name=name,
            phone=phone,
            email=email,
            telegram_id=message.from_user.id,
        )
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 404:
            await state.clear()
            await message.answer(
            "Не удалось отправить заявку, откройте ссылку заново.",
            reply_markup=remove_keyboard(),
        )
        return
    except httpx.RequestError:
        await message.answer(
            "Не удалось подтвердить отправку заявки.",
            reply_markup=remove_keyboard(),
        )
        return

    await state.clear()
    await message.answer(
        f"Спасибо, {name}! Ваша заявка принята. Менеджер свяжется с вами.",
        reply_markup=remove_keyboard(),
    )
