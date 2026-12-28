from backend.main import (
    ASSET_CACHE_CONTROL,
    HTML_CACHE_CONTROL,
    app,
    cache_control_for_path,
    health_check,
)


async def test_api_and_health_report_the_same_product() -> None:
    assert app.title == "LightningArena"
    assert await health_check() == {"app": app.title, "status": "healthy"}


def test_hashed_frontend_assets_use_long_immutable_cache() -> None:
    assert cache_control_for_path("/assets/index-AbCd1234.js") == ASSET_CACHE_CONTROL


def test_html_entrypoints_are_revalidated() -> None:
    assert cache_control_for_path("/") == HTML_CACHE_CONTROL
    assert cache_control_for_path("/app") == HTML_CACHE_CONTROL


def test_api_responses_do_not_receive_static_cache_policy() -> None:
    assert cache_control_for_path("/api/v1/problems") is None


def test_developer_guide_is_not_a_product_route() -> None:
    product_routes = {route.path for route in app.routes}
    assert "/guide" not in product_routes
    assert "/guide/judge-pipeline" not in product_routes
    assert cache_control_for_path("/guide") is None
    assert cache_control_for_path("/guide/judge-pipeline") is None
