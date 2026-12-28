"""Tests for configuration settings."""


class TestSettings:
    """Test cases for Settings configuration."""

    def test_settings_can_be_instantiated(self):
        """Test that Settings can be instantiated."""
        from backend.core.config import Settings
        settings = Settings()
        assert settings.APP_NAME == "LightningArena"
        assert settings.APP_VERSION == "1.0.0"

    def test_judge_queue_name(self):
        """Test judge queue name configuration."""
        from backend.core.config import Settings
        settings = Settings()
        assert settings.JUDGE_QUEUE_NAME == "judge_tasks"

    def test_cors_origins_list(self):
        """Test CORS origins is a list."""
        from backend.core.config import Settings
        settings = Settings()
        assert isinstance(settings.CORS_ORIGINS, list)
        assert "http://localhost:3000" in settings.CORS_ORIGINS

    def test_security_settings(self):
        """Test security-related settings."""
        from backend.core.config import Settings
        settings = Settings()
        assert settings.SECRET_KEY is not None
        assert len(settings.SECRET_KEY) > 0
        assert settings.ALGORITHM == "HS256"
        assert settings.ACCESS_TOKEN_EXPIRE_MINUTES == 720
        assert settings.REFRESH_TOKEN_EXPIRE_DAYS == 30

    def test_default_limits(self):
        """Test default judge limits."""
        from backend.core.config import Settings
        settings = Settings()
        assert settings.DEFAULT_TIME_LIMIT == 1000
        assert settings.DEFAULT_MEMORY_LIMIT == 256

    def test_database_url_uses_postgresql(self):
        """Test database URL uses postgresql."""
        from backend.core.config import Settings
        settings = Settings()
        assert "postgresql" in settings.DATABASE_URL

    def test_redis_url_uses_redis_protocol(self):
        """Test Redis URL uses redis:// protocol."""
        from backend.core.config import Settings
        settings = Settings()
        assert settings.REDIS_URL.startswith("redis://")

    def test_prefixed_settings_and_existing_dotenv(self, tmp_path, monkeypatch):
        from backend.core.config import Settings

        env = tmp_path / ".env"
        env.write_text(
            "DATABASE_URL=postgresql://db/existing\n"
            "AI_MODEL=old\nARENA_AI_MODEL=new\n"
            'ARENA_CORS_ORIGINS=["https://arena.snowstormlightning.top"]\n'
        )
        for key in ("DATABASE_URL", "AI_MODEL", "CORS_ORIGINS"):
            monkeypatch.delenv(key, raising=False)
            monkeypatch.delenv(f"ARENA_{key}", raising=False)
        settings = Settings(_env_file=env)
        assert settings.DATABASE_URL == "postgresql://db/existing"
        assert settings.AI_MODEL == "new"
        assert settings.CORS_ORIGINS == ["https://arena.snowstormlightning.top"]

        monkeypatch.setenv("DATABASE_URL", "postgresql://db/legacy")
        monkeypatch.setenv("ARENA_DATABASE_URL", "postgresql://db/lightningarena")
        assert Settings(_env_file=env).DATABASE_URL == "postgresql://db/lightningarena"

    def test_fresh_install_defaults(self, monkeypatch):
        from backend.core.config import Settings

        for name in ("DATABASE_URL", "JUDGE_CONTAINER_IMAGE", "JUDGE_USE_DOCKER"):
            monkeypatch.delenv(name, raising=False)
            monkeypatch.delenv(f"ARENA_{name}", raising=False)
        settings = Settings(_env_file=None)
        assert settings.DATABASE_URL.endswith("/lightningarena")
        assert settings.JUDGE_CONTAINER_IMAGE == "lightningarena-judge:latest"
        assert settings.JUDGE_USE_DOCKER is True

    def test_unsafe_execution_requires_explicit_arena_setting(self, monkeypatch):
        from backend.core.config import Settings

        monkeypatch.delenv("ARENA_ALLOW_UNSAFE_LOCAL_EXECUTION", raising=False)
        monkeypatch.setenv("ALLOW_UNSAFE_LOCAL_EXECUTION", "true")
        monkeypatch.setenv("FASTOJ_ALLOW_UNSAFE_LOCAL_EXECUTION", "true")
        assert Settings(_env_file=None).ALLOW_UNSAFE_LOCAL_EXECUTION is False
        monkeypatch.setenv("ARENA_ALLOW_UNSAFE_LOCAL_EXECUTION", "true")
        assert Settings(_env_file=None).ALLOW_UNSAFE_LOCAL_EXECUTION is True
