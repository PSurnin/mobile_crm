from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from aiogram.filters.command import CommandObject
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage

from src.tg_bot.handlers.start import LeadForm, handle_start


@pytest.fixture
def lead_handler(monkeypatch, tmp_path):
    # The bot reads .env on import. Keep the tests independent of local settings.
    with monkeypatch.context() as config:
        config.chdir(tmp_path)
        from src.tg_bot.handlers.lead import handle_email

    return handle_email


@pytest.fixture
async def lead_form():
    state = FSMContext(
        storage=MemoryStorage(),
        key=StorageKey(bot_id=1, chat_id=42, user_id=42),
    )
    await state.set_state(LeadForm.waiting_email)
    await state.set_data({
        "invite_token": "test-invite",
        "name": "Alex",
        "phone": "+79991234567",
    })
    message = SimpleNamespace(
        text="alex@example.com",
        from_user=SimpleNamespace(id=42),
        answer=AsyncMock(),
    )
    return message, state


async def test_invalid_invite_clears_form_and_requires_new_link(
    lead_handler, lead_form, monkeypatch,
):
    message, state = lead_form
    response = httpx.Response(
        404,
        json={"detail": "Invalid invite token"},
        request=httpx.Request("POST", "http://api.test/bot/leads/"),
    )
    monkeypatch.setattr(httpx.AsyncClient, "post", AsyncMock(return_value=response))

    await lead_handler(message, state)

    message.answer.assert_awaited_once()
    assert "ссылк" in message.answer.await_args.args[0]
    assert await state.get_state() is None
    assert await state.get_data() == {}

    message.answer.reset_mock()
    message.text = "/start"
    await handle_start(message, state, CommandObject(command="start"))

    message.answer.assert_awaited_once()
    assert "ссылк" in message.answer.await_args.args[0]
    assert await state.get_state() is None


@pytest.mark.parametrize(
    "post_result",
    [
        pytest.param(httpx.ReadTimeout("API response timed out"), id="read-timeout"),
        pytest.param(
            httpx.Response(
                500,
                request=httpx.Request("POST", "http://api.test/bot/leads/"),
            ),
            id="http-500",
        ),
    ],
)
async def test_api_failure_keeps_form(lead_handler, lead_form, monkeypatch, post_result):
    message, state = lead_form
    draft = await state.get_data()
    post = AsyncMock(side_effect=[post_result])
    monkeypatch.setattr(httpx.AsyncClient, "post", post)

    await lead_handler(message, state)

    post.assert_awaited_once()
    message.answer.assert_awaited_once()
    assert "не удалось подтвердить" in message.answer.await_args.args[0].lower()
    assert await state.get_state() == LeadForm.waiting_email.state
    saved_data = await state.get_data()
    for key, value in draft.items():
        assert saved_data[key] == value


async def test_created_lead_clears_form_and_confirms_submission(
    lead_handler, lead_form, monkeypatch,
):
    message, state = lead_form
    response = httpx.Response(
        201,
        json={"public_id": "test-lead"},
        request=httpx.Request("POST", "http://api.test/bot/leads/"),
    )
    monkeypatch.setattr(httpx.AsyncClient, "post", AsyncMock(return_value=response))

    await lead_handler(message, state)

    message.answer.assert_awaited_once()
    assert "заявка принята" in message.answer.await_args.args[0].lower()
    assert await state.get_state() is None
    assert await state.get_data() == {}
