# Obsidian Plugin: 小米笔记同步插件

[![GitHub license](https://badgen.net/github/license/Naereen/Strapdown.js)](https://github.com/emac/obsidian-minote-plugin/blob/master/LICENSE)
[![Github all releases](https://img.shields.io/github/downloads/emac/obsidian-minote-plugin/total.svg)](https://GitHub.com/emac/obsidian-minote-plugin/releases)
[![GitLab latest release](https://badgen.net/github/release/emac/obsidian-minote-plugin/all)](https://github.com/emac/obsidian-minote-plugin/releases)

Obsidian 小米笔记同步插件是一个社区插件，用来将[小米笔记](https://i.mi.com/note/h5#/)转换为 Markdown 格式保存到 Obsidian 指定的文件夹中。首次使用，如果笔记数量较多，更新会比较慢，后面再去更新的时候只会增量更新有变化的笔记，一般速度很快。

## 更新历史
https://github.com/emac/obsidian-minote-plugin/releases

## 功能
- 按文件夹存放笔记，同时保留笔记的创建时间和修改时间
- 自动下载笔记中的图片，并将引用方式替换成 Markdown 格式
- 替换 `<background>` 标签为 `<span>` 标签，以支持文字高亮
- 去除多余的 `<text>`、`<new-format/>` 标签
- 兼容旧版本无标题笔记（根据首行内容和笔记 ID 自动生成标题）
- 支持强制同步模式，即全量覆盖更新
- 支持非中国区的小米云服务
- 支持使用外部浏览器（Chrome/Edge/Chromium）登录，插件通过 CDP 自动抓取 Cookie，不再依赖内置登录窗口

## 安装方法
打开 Obsidian 的设置页面，点选左侧`第三方插件`，点击`关闭安全模式`按钮以启用第三方插件，点击社区插件市场的`浏览`按钮，搜索 `minote`，找到 `Minote Sync` 插件，然后安装和启用。也可以直接在 [releases](https://github.com/emac/obsidian-minote-plugin/releases) 页面手动下载最新版本。

## 设置
1. 打开 Obsidian 的设置页面，找到 `Minote Sync` 进入到插件设置页面
2. 点击右侧 `登录` 按钮，会自动打开一个外部浏览器窗口（使用独立的浏览器配置目录）
3. 在外部浏览器中完成小米账号登录，插件会自动抓取 Cookie、显示个人昵称，无需手动复制
4. Cookie 过期后点击 `刷新Cookie`，如果外部浏览器仍保持登录会自动完成，否则重新登录一次即可
5. 注销登录会清除插件 Cookie 和外部浏览器的独立登录目录
6. 设置笔记保存位置，默认保存到 `/minote` 文件夹，可以修改为其他位置

![](/minote-sync-settings.jpg)

## 使用
⚠️ 本插件采用覆盖式更新，请不要在同步的文件里修改内容。

增量同步：点击左侧 Ribbon 上的小米笔记按钮(![](/cloud-download.png))，或者 `command+P(windows ctrl+P)` 调出 Command Pattle 输入 `Minote` 找到`同步小米笔记`并点击。

全量同步：右键点击左侧 Ribbon 上的小米笔记按钮(![](/cloud-download.png))然后选择`强制同步小米笔记`，或者 `command+P(windows ctrl+P)` 调出 Command Pattle 输入 `Minote` 找到`强制同步小米笔记`并点击。

## 已知问题
- 一段时间不使用本插件，Cookie 可能会失效，需要到插件设置页面点击刷新Cookie。
- 偶尔可能会有网络连接问题，重新点击同步即可，已同步的笔记不会再次更新。
- 本插件采用覆盖式更新，不会自动清理已删除的笔记，如需清理过期笔记，请先删除本地笔记文件夹，然后执行一次全量同步。

## TODO
- [ ] 支持思维笔记
- [ ] 支持待办
- [ ] 支持移动端

## 赞赏
<img src="/wechat-sponsors.jpg" width=30% />

## 免责声明
所有笔记内容均来自小米云服务，用户登录即授权本插件同步用户的笔记内容到本地。

## 感谢
- [Weread Plugin](https://github.com/zhaohongxuan/obsidian-weread-plugin)
- [minote-Obsidian](https://github.com/yulittlemoon/minote-Obsidian)
- [Obsidian Plugin Developer Docs](https://marcus.se.net/obsidian-plugin-docs/)

---

# Obsidian Plugin: Minote Sync Plugin

This community plugin syncs your [Xiaomi notes](https://i.mi.com/note/h5#/) to Obsidian by converting them to Markdown format and saving them in a specified folder. The initial sync might be slow if you have many notes, but subsequent syncs will only update changed notes incrementally.

## Features
- Stores notes in folders while preserving their creation time and modification time
- Automatically downloads images from notes and converts references to Markdown format
- Replaces `<background>` tags with `<span>` tags to support text highlighting
- Removes redundant `<text>`、`<new-format/>` tags
- Compatible with old version untitled notes (auto-generates titles based on first line and note ID)
- Supports force sync mode for full overwrite updates
- Supports Xiaomi Cloud Services in non-Chinese regions

## Installation
Open Obsidian settings, go to `Community plugins` on the left, click the `Turn off safe mode` button to enable third-party plugins. Click the `Browse` button in the Community plugins marketplace, search for `minote`, find `Minote Sync` plugin, then install and enable it. You can also manually download the latest version from the [release](https://github.com/emac/obsidian-minote-plugin/releases) page.

## Settings
1. Open Obsidian settings, find `Minote Sync` in the plugin settings
2. Click the `Login` button and an external browser window (Chrome/Edge) will open automatically
3. Sign in with your Xiaomi account in the external browser. The plugin automatically captures the Cookie via CDP, no copy-paste required
4. When the Cookie expires, click `Refresh Cookie`. If the external browser is still signed in, this completes automatically; otherwise sign in once more
5. Logout clears the plugin Cookie and the dedicated browser profile
6. Set note storage location (default is `/minote` folder)

## Usage
⚠️ This plugin uses overwrite-based updates. Please don't modify content in synced files.

Incremental Sync: Click the Xiaomi notes button(![](/cloud-download.png)) in the left Ribbon, or use `command+P(windows ctrl+P)` to open Command Palette and search for `Minote` and choose the first option.

Full Sync: Right-click the Xiaomi notes button(![](/cloud-download.png)) in the left Ribbon and choose the second option, or use `command+P(windows ctrl+P)` to open Command Palette and search for `Minote` and choose the second option.

## Known Issues
- Cookie may expire after periods of inactivity, requiring a refresh in plugin settings (automatic when the external browser is still signed in)
- Occasional network connection issues may occur; simply retry sync (already synced notes won't update again)
- This plugin uses overwrite-based updates and does not automatically remove deleted notes. To clean up outdated notes, please delete the local notes folder first, then perform a full sync

## TODO
- [ ] Support mind maps
- [ ] Support todos
- [ ] Support mobile devices

## Disclaimer
All note content comes from Xiaomi Cloud Services. User login authorizes this plugin to sync notes to local storage.

## Acknowledgments
- [Weread Plugin](https://github.com/zhaohongxuan/obsidian-weread-plugin)
- [minote-Obsidian](https://github.com/yulittlemoon/minote-Obsidian)
- [Obsidian Plugin Developer Docs](https://marcus.se.net/obsidian-plugin-docs/)
