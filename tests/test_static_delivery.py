from backend.main import (
    ASSET_CACHE_CONTROL,
    HTML_CACHE_CONTROL,
    cache_control_for_path,
)


def test_hashed_frontend_assets_use_long_immutable_cache() -> None:
    assert cache_control_for_path("/assets/index-AbCd1234.js") == ASSET_CACHE_CONTROL


def test_html_entrypoints_are_revalidated() -> None:
    assert cache_control_for_path("/") == HTML_CACHE_CONTROL
    assert cache_control_for_path("/app") == HTML_CACHE_CONTROL


def test_api_responses_do_not_receive_static_cache_policy() -> None:
    assert cache_control_for_path("/api/v1/problems") is None
