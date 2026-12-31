<h1 align="center">
  <a href="https://haoo-7.github.io/Obsidian-Dayline/"><img src="./assets/readme/dayline-mark.svg" width="112" alt="Dayline 标志"></a>
  <br>
  Dayline Journal
</h1>

<p align="center">在 Obsidian 里，用照片月历和时间轴翻阅你的 Markdown 日记。</p>

<p align="center">
  <a href="https://github.com/Haoo-7/Obsidian-Dayline/releases/latest"><img src="https://img.shields.io/github/v/release/Haoo-7/Obsidian-Dayline?label=release&color=047857&labelColor=454545&style=flat" alt="最新版本"></a>
  <img src="https://img.shields.io/badge/Obsidian-1.5.0%2B-c2410c?style=flat&labelColor=454545" alt="Obsidian 1.5.0+">
  <img src="https://img.shields.io/badge/Desktop-Mobile-1d4ed8?style=flat&labelColor=454545" alt="桌面端和移动端">
</p>

<p align="center">
  <a href="https://obsidian.md/plugins?id=dayline-journal"><strong>安装插件</strong></a> ·
  <a href="https://haoo-7.github.io/Obsidian-Dayline/">产品介绍</a> ·
  <a href="./CHANGELOG.md">更新日志</a> ·
  <a href="./README.en.md">English</a>
</p>

![左侧是 2026 年 7 月的照片月历，右侧时间轴按 #release 筛出两篇日记](./screenshots/dayline-showcase.png)

<p align="center">
  <a href="./showcase/README.md">试用演示日记</a> ·
  <a href="./showcase/MEDIA_ATTRIBUTIONS.md">照片来源</a>
</p>

## 用 Dayline 做什么

- **按照片找日记**。在月历上点一张照片，直接打开当天的原文。也可以切到「照片墙」，按月翻看或平铺浏览所有照片。
- **按线索搜索**。搜索日记全文，或按日期、来源、心情、媒体、位置和标签筛选。点击已选条件可以直接修改，点「×」即可移除。
- **记录心情**。在日记里运行「记录当前日记心情」，从五级心情中选出当天的感受，写下标签和备注。打开「洞察」，查看一整年的心情像素墙和变化趋势。
- **重温过去**。用「打开去年今日」翻看往年同一天的日记和照片，或用「随机回忆」读一篇旧日记。
- **回顾这一年**。按月重温日记和照片，把写作统计与原文链接保存为可编辑的 Markdown 年报。

## 从已有的日记开始

1. **安装并启用**。打开 Obsidian 的「设置 → 第三方插件 → 浏览」，搜索 **Dayline Journal**，选择作者为 **Haoo** 的插件。支持 Obsidian 1.5.0 及以上版本的桌面端和移动端。
2. **选好日记目录**。进入「设置 → Dayline Journal → 日历和日记 → 日记来源目录」。如果你在用官方「每日笔记」，开启「跟随官方每日笔记」即可复用目录、日期格式和模板。也可以手动填写，默认路径为 `Calendar/Daily/YYYY-MM-DD.md`。
3. **核对路径并点击「应用」**。例如，已有日记是 `日记/2026/07/2026-07-20.md`，就把目录设为 `日记`，日期格式设为 `YYYY/MM/YYYY-MM-DD`。修改设置后，Dayline 会重新索引，原文件保留在原处。
4. **打开一篇日记**。在命令面板运行「打开 Dayline」，切到有记录的月份，点击日期。点击空白日期并确认，就能按配置的模板新建日记。

桌面端点击侧边工具栏的 Dayline 标志，可以分别打开月历和时间轴。手机端用视图顶部的按钮切换。也可以从命令面板运行「打开日记时间线」。

**试用演示日记**。将仓库里的 [Dayline Demo](./showcase/Dayline%20Demo) 文件夹复制到测试库，把日记目录设为 `Dayline Demo/Daily`。切到 2026 年 7 月，在时间轴按 `#release` 筛选，就能找到7 月 7 日和 20 日的两篇记录。

<details>
<summary><strong>手动安装、BRAT 和旧版迁移</strong></summary>

- **手动安装**。下载 [dayline.zip](https://github.com/Haoo-7/Obsidian-Dayline/releases/latest/download/dayline.zip)，解压到笔记库的 `.obsidian/plugins/dayline-journal/`。确认 `manifest.json` 就在这一级目录，重载 Obsidian 并启用插件。
- **BRAT**。在 [BRAT](https://github.com/TfTHacker/obsidian42-brat) 中添加 Beta 插件 `Haoo-7/Obsidian-Dayline`，再启用 Dayline Journal。
- **旧版迁移**。新插件目录缺少 `data.json` 时，Dayline 会尝试从旧版 `dayline` 或 Calendar Sidebar 1.x 迁移设置。日记和心情记录沿用原文件。

</details>

## 做一份年度回顾

在时间轴选好标签或打开「仅收藏」，再点**年度回顾**，就能只回顾这组日记。要看全年所有记录，可以直接从命令面板运行「年度回顾」。

- **比较不同年份**。点击年份查看各年的日记篇数和每月分布。选中一年，查看写作天数、最长连续写作天数、收藏数、照片数和心情分布。一天写多篇日记，写作天数只计一天。
- **翻看每月回忆**。每个有记录的月份展示一篇日记，优先使用照片墙月封面对应的记录。点击卡片回到原文。
- **生成 Markdown 年报**。在右上角「···」菜单生成可编辑的年报，包含统计、每月日记链接和本地照片。以 2026 年为例，首次生成的文件是 `Dayline Exports/Dayline 2026.md`，再次生成会另存为 `Dayline 2026-2.md`，保留你的批注。

## 把统计和回忆放进首页或周记

将下面任意一个代码块复制到 Markdown 笔记，在实时预览或阅读视图中查看。三个代码块依次显示**写作统计**、**往年今日**和**年度心情像素墙**。

````markdown
```dayline-stats
```

```dayline-on-this-day
limit: 3
showCover: true
```

```dayline-heatmap
```
````

`limit` 控制回忆条数，默认显示 3 条。用 `showCover: false` 隐藏封面。像素墙默认显示当年，也可以在块内写 `year: 2025` 固定年份。

## 笔记、数据与隐私

- **日记正文**保存在你选择的 Markdown 文件里。心情记录默认保存在 `Calendar/journal-metadata.json`。开启心情镜像后，保存心情时会同时更新笔记属性 `mood` 和 `mood_labels`。
- **天气**默认关闭。启用后，查询坐标会发送给 [Open-Meteo](https://open-meteo.com/)，天气快照保存在插件的 `data.json`。移动端点击「使用当前位置」旁的「定位」按钮时才读取一次位置，坐标保留两位小数。
- **照片位置**有两个独立开关，默认都关闭。「保存照片位置到笔记」会将新增照片的 EXIF 坐标写入日记属性。「解析 GPS 地点」会把坐标发送给 OpenStreetMap Nominatim 查询地名。

<details>
<summary><strong>日记没有显示？检查目录、日期格式和导入来源</strong></summary>

- **目录和模板**。清空目录或填 `/` 表示笔记库根目录。使用默认日期格式时，根目录只索引顶层文件。自定义日期格式要匹配实际路径。可以选用库内的 Markdown 模板，也可以留空。使用「跟随官方每日笔记」时需启用对应的核心插件。
- **外部导入**。先用 [Day One Importer](https://github.com/MarcDonald/obsidian-day-one-importer) 或 [Obsidian Importer](https://github.com/obsidianmd/obsidian-importer) 将记录转成 Markdown，再到「日记来源目录」添加导入目录。
- **日期识别**。外部来源可指定日期字段，也可使用 `date`、`creationDate` 或日期开头的文件名。到「高级 → 日历和日记 → 日记工具」检查缺少可用日期的记录。

</details>

<details>
<summary><strong>常用设置与数据维护</strong></summary>

打开「设置 → Dayline Journal」。新安装时界面语言跟随系统。

| 分组 | 可以调整的内容 |
| --- | --- |
| **常规** | 显示语言、每周起始日、新手引导、更新后是否自动显示更新日志。 |
| **日历和日记** | 日记来源、近七天心情趋势、时间轴标题、心情色点或色条、已写日期填色、同日多篇角标。启用天气后还可分别控制天气卡片、位置和日期图标。 |
| **心情** | 将心情镜像到笔记属性，设置当天还没写日记时的提醒，恢复失去关联的心情记录。 |
| **天气** | 手动填写经纬度，选择温度单位、卡片字段和自动获取方式。历史天气取决于归档覆盖。 |
| **媒体元数据与隐私** | 显示 EXIF、保存照片位置、解析 GPS 地点、缓存图片预览。 |
| **去年今日** | 将入口放到天气卡片或顶栏，也可关闭。摘要可选正文、指定属性、自定义模板或隐藏。 |
| **支持** | 查看更新日志、检查更新。也可以从命令面板运行「显示更新日志」。 |

展开**高级**可找到以下选项。

- **日历和日记**。筛选缩略图来源，检测外部导入目录。
- **天气**。调整时区、缓存时长或回填历史天气。默认缓存 2 小时。
- **媒体元数据与隐私**。桌面端将 HEIC/HEIF 缩略图和照片预览写入「图片缓存目录」，默认为 `.dayline/thumbs`。手机和平板可以读取同步过来的缩略图。使用 Obsidian Sync 时，请选择可同步的可见目录。清空目录设置可关闭磁盘缓存。
- **数据与维护**。修改心情元数据路径，导出 CSV 或 JSON，备份和恢复心情记录，检查数据完整性，或导入笔记属性中的心情。

</details>

## 开发与反馈

```bash
npm install
npm run typecheck
npm test
npm run build
```

`src/main.ts` 是构建入口，根目录的 `main.js` 由构建生成。发版时运行 `npm run package:release` 和 `npm run verify:release:zip`。

[反馈问题](https://github.com/Haoo-7/Obsidian-Dayline/issues) · [更新日志](./CHANGELOG.md) · [MIT 许可证](./LICENSE) · [第三方声明](./THIRD_PARTY_NOTICES.md)

## 支持 Dayline

如果 Dayline 帮你养成了写日记的习惯，欢迎给项目点个 Star，或通过 [爱发电](https://afdian.com/a/Haoo7)、[Ko-fi](https://ko-fi.com/E1V228F6CK) 或微信请作者和猫喝杯咖啡。

<details>
<summary>微信赞赏</summary>

<img src="./assets/readme/sponsor-wechat.jpg" width="240" alt="Haoo 的微信赞赏码">

</details>
