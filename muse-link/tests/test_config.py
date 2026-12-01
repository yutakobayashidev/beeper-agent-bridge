import pytest

from muse_link import config

TOKEN = "t" * 40


@pytest.fixture
def env(tmp_path, monkeypatch):
    token = tmp_path / "token"
    token.write_text(TOKEN)
    monkeypatch.setenv("MUSEGADGET_STATE_DIR", str(tmp_path / "state"))
    monkeypatch.setenv("MUSE_LINK_TOKEN_FILE", str(token))
    monkeypatch.delenv("MUSE_LINK_PROMPT_FILE", raising=False)
    return tmp_path, monkeypatch


def test_uses_the_default_prompt(env):
    assert config.load().prompt == config.DEFAULT_PROMPT


def test_reads_the_operator_prompt(env):
    tmp_path, monkeypatch = env
    prompt = tmp_path / "prompt.txt"
    prompt.write_text("Reply to every message.\n")
    monkeypatch.setenv("MUSE_LINK_PROMPT_FILE", str(prompt))
    assert config.load().prompt == "Reply to every message."


def test_rejects_an_empty_prompt(env):
    tmp_path, monkeypatch = env
    prompt = tmp_path / "prompt.txt"
    prompt.write_text("  \n")
    monkeypatch.setenv("MUSE_LINK_PROMPT_FILE", str(prompt))
    with pytest.raises(ValueError, match="MUSE_LINK_PROMPT_FILE"):
        config.load()
