from src.app.core.schemas.users import UserCreate, UserRead, TokenResponse, UserLogin
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import ValidationError
from src.app.core.db.database import get_session
from src.app.repositories.users import UserRepository
from src.app.services.auth import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])

def get_auth_service(session: AsyncSession = Depends(get_session)) -> AuthService:
    return AuthService(UserRepository(session))

@router.post("/register", response_model=UserRead, status_code=201)
async def register(
    data: UserCreate,
    service: AuthService = Depends(get_auth_service),
):
    return await service.register(data)

# Deprecate
@router.post("/login", response_model=TokenResponse)
async def login(
    data: UserLogin,
    service: AuthService = Depends(get_auth_service),
):
    return await service.login(data)


@router.post("/token", response_model=TokenResponse)
async def token_login(
    form_data: OAuth2PasswordRequestForm = Depends(),
    service: AuthService = Depends(get_auth_service),
):
    try:
        data = UserLogin(
            email = form_data.username,
            password = form_data.password,
        )
    except ValidationError as exc:
        raise HTTPException(
            status_code=422,
            detail="Enter a valid email address in the username field.",
        ) from exc
    return await service.login(data)
