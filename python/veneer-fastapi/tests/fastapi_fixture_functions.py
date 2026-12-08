"""The six functions of packages/ssr/tests/fixtures/function-calls.json, for FastAPI.

`create_comment` is async and the others are sync, so the router runs each kind. The CLI test
writes the manifest of this module: `python -m veneer.functions fastapi_fixture_functions`.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from veneer_fastapi import functions


class NewComment(BaseModel):
    post_id: int = Field(ge=1)
    body: str = Field(min_length=1, max_length=2000)


class CommentOut(BaseModel):
    id: int
    body: str


class Author(BaseModel):
    name: str
    user_id: int = None  # optional, and not null


class Echo(BaseModel):
    text: str
    tags: list[Annotated[str, Field(min_length=1)]] = Field(max_length=3)
    flag: bool
    ratio: float
    color: Literal["red", "green", "blue"]
    count: int = Field(default=None, ge=0, le=10)
    note: str | None = Field(default=None, max_length=20)
    author: Author


class Leak(BaseModel):
    id: int


@functions.function
def bad_result() -> int:
    return "three"


@functions.function
async def create_comment(args: NewComment) -> CommentOut:
    functions.refresh()
    return CommentOut(id=3, body=args.body)


@functions.function
def echo(args: Echo) -> Echo:
    # The keys that the call sent, as the reference host sends back its args: a form leaves out
    # the optional key `note`, and the default None of the model is not in the value.
    return args.model_dump(exclude_unset=True)


@functions.function
def fail() -> None:
    raise RuntimeError("secret: the password is hunter2")


@functions.function
def leak() -> Leak:
    return {"id": 1, "password_digest": "secret"}


@functions.function
def nothing() -> None:
    return None
