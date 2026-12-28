# 本地交互式系统导览

交互式系统导览是仓库内的开发者教学页面，不属于 LightningArena 产品，也不会由生产 API 提供。

## 启动本地导览服务器

先进入 LightningArena 仓库根目录：

```bash
cd /path/to/lightningarena
```

然后启动仅监听本机的静态文件服务器：

```bash
uv run python -m http.server 8765 --bind 127.0.0.1
```

浏览器打开：

[http://127.0.0.1:8765/docs/project-guide/interactive/](http://127.0.0.1:8765/docs/project-guide/interactive/)

服务器需要从仓库根目录启动。这样页面中的 `../../../backend/...` 和
`../../../frontend/...` 相对链接才能正确定位到当前 checkout 的本地源码。

使用结束后，在运行服务器的终端按 `Ctrl+C` 停止。

## 不启动服务器也可以使用

也可以直接用浏览器打开
[index.html](index.html)。这种方式不需要 LightningArena、PostgreSQL、Redis 或 Docker 正在运行。

部分浏览器会限制 `file://` 页面打开源码或使用剪贴板。遇到这种情况，使用上面的本地服务器
方式即可。页面始终会显示仓库相对路径和可复制的 `rg` 命令，因此也可以在终端或编辑器中
手动定位。

## 端口冲突

如果 `8765` 已被占用，可以换一个仅本机使用的端口，例如：

```bash
uv run python -m http.server 8876 --bind 127.0.0.1
```

对应访问地址为：

```text
http://127.0.0.1:8876/docs/project-guide/interactive/
```

不要把这个临时文档服务器绑定到 `0.0.0.0`，也不要把它暴露到公网。
