from aiogram import Router
from aiogram.types import Message
from aiogram.filters import CommandStart
from aiogram.filters.command import CommandObject
from aiogram.fsm.context import FSMContext
from aiogram.fsm.state import State, StatesGroup

from src.tg_bot.keyboards.reply import remove_keyboard

router = Router()

class LeadForm(StatesGroup):
    waiting_name = State()
    waiting_phone = State()
    waiting_email = State()

@router.message(CommandStart())
async def handle_start(message: Message, state: FSMContext, command: CommandObject):
    invite_token = command.args
    if not invite_token:
        invite_token = (await state.get_data()).get("invite_token")

    if not invite_token:
        await message.answer(
            "Привет! Для начала работы используйте ссылку от менеджера.",
            reply_markup=remove_keyboard(),
        )
        return

    await state.set_data({"invite_token": invite_token})
    await state.set_state(LeadForm.waiting_name)
    await message.answer("Привет! Как вас зовут?", reply_markup=remove_keyboard())
