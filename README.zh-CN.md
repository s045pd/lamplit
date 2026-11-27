<div align="center">

# Lamplit

**一起安静地学习。**

一个用 3D 画出来的在线自习室。选个房间，找张桌子坐下，开始计时，和此刻正在学习的人一起用功：电脑浏览器、手机、VR 头显都能用。一条命令就能部署到你自己的 Cloudflare 免费账号上。

[English](README.md) · **简体中文**

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/s045pd/lamplit)
&nbsp;
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-F3EBDC?style=flat-square&labelColor=2A2019)](LICENSE)
[![Runs on the Cloudflare free plan](https://img.shields.io/badge/runs%20on-Cloudflare%20free%20plan-B98A3E?style=flat-square&labelColor=2A2019)](DEPLOY.md#what-the-free-plan-covers)
[![No tracking](https://img.shields.io/badge/tracking-none-2F5A45?style=flat-square&labelColor=2A2019)](#默认就不留痕迹)

**在线试用：**[skillbay.dev/play/lamplit](https://skillbay.dev/play/lamplit/)（谁都可以进去看；在那里坐下需要一个免费的 SkillBay 账号。你自己部署的版本，任何人都能直接坐下）

<img src="docs/images/lamplit-reading-room.webp" width="860" alt="夜里的阅览室：雨打在高高的拱形窗上，一排排橡木书桌上亮着绿色台灯，大约一半的座位上有小人在学习，头顶的小牌子写着国旗、科目和这一轮专注了多少分钟。" />

</div>

## 目录

- [能做什么](#能做什么)
- [默认就不留痕迹](#默认就不留痕迹)
- [自己部署一个](#自己部署一个)
- [在你自己的网站上用这些房间](#在你自己的网站上用这些房间)
- [改成你自己的](#改成你自己的)
- [怎么搭起来的](#怎么搭起来的)
- [开发](#开发)
- [许可和致谢](#许可和致谢)

## 能做什么

### 三个可以学习的房间

- **阅览室**：入夜的拱顶图书馆，雨打高窗，每张桌上一盏绿色台灯。24 个座位。
- **夜行列车**：月光下穿过雪原的观景车厢，桌上有台灯，耳边是铁轨声。16 个座位。
- **玻璃花房**：雨天早晨的玻璃温室咖啡馆，蕨类、陶盆和咖啡香。20 个座位。

<p>
<img src="docs/images/lamplit-night-train.webp" width="424" alt="夜行列车：夜里的胡桃木观景车厢，小桌旁是梅子色丝绒椅，丝绸台灯亮着，过道两边都有小人在学习，窗外月光下的雪原和松林向后掠过。" />
<img src="docs/images/lamplit-glasshouse.webp" width="424" alt="玻璃花房：雨天早晨，弧形铁架玻璃屋顶下的咖啡馆，长条大理石桌旁有小人在学习，曲木椅、花砖地面、棕榈和蕨类，绿色瓷砖吧台上方亮着暖色球灯。" />
</p>

一个房间坐满了，下一个人会进到一模一样的新房间，谁都不用排队等座位。

### 点一下就坐下

输入一个名字（或者用它帮你起的），说说你在忙什么，选好计时，按 **Sit down**，一个代表你的小人就会在空桌前坐下，也可以自己挑：点 **Choose a desk**，每张空桌上会出现一张带号码的小卡片；坐下以后点 **Move desk** 还能换。坐下时是房间视角，镜头绕着你的桌子，看得见你和大家在一起；按 **V** 切到书桌视角。不用注册，不用邮箱，没有新手引导。只想看看也可以。

<img src="docs/images/lamplit-at-your-desk.webp" width="860" alt="坐在阅览室里：视角越过你自己小人的肩膀望向书桌，绿色台灯后面是对面在学习的人。角落的计时卡片显示第一轮专注还剩 15:54，底部的小工具栏可以切换书桌视角和房间视角、声音、名字显示和离开。" />

### 你自己的计时器

25/5、50/10、90/15，或者你自己定的时长，每四轮有一次长休息。计时按墙上的真实时间走，所以标签页睡了二十分钟，一醒来时间就是对的，标签标题上也显示着时间。专注时，你的小人会埋头做事；休息时会伸个懒腰；休息结束十分钟还没回来，就显示为离开。

### 是人，不是资料卡

坐在桌前的每个小人都是此刻正在学习的某个人。穿制服的是房间里一直在忙的店员：阅览室的图书管理员和馆员，列车上的吧台服务员和列车员，咖啡馆的咖啡师和园丁。他们不算人数，也点不开。学习的人头顶的牌子写着国旗（只有本人选择显示时才有）、在忙什么、这一轮专注了多久。点一下小人可以看更多，还能送出三种小小的鼓励之一：鼓掌、一杯茶、「加油」。这里没有聊天，所以除了名字（会过滤）之外没什么需要管理的。

### 和朋友一起学

开一个私人房间，复制邀请链接发给朋友。只有拿到链接的人能进来；它不会出现在列表里，最后一个人离开 12 小时后就会被忘掉。

### 没有音频文件的声音

雨打玻璃、房间自己的声音（图书馆的安静、列车的铁轨、咖啡馆的低语）、翻书、铅笔、轻轻的键盘声，还有一台 lo-fi 桌面收音机，全都用 Web Audio 在浏览器里实时合成。每种声音都有自己的音量条，你不点就什么都不会响。

### 手机和 VR

在手机上，房间铺满屏幕，计时器在顶部，按钮在拇指够得着的地方。在 VR 头显里（Apple Vision Pro、Meta Quest），你坐在房间里自己的桌前，计时照常进行；如果只是来看看，还可以在过道里走一走。

### 计时器页面

Worker 还会提供一组简单、能直接用的计时器页面（`/timer/…`）和站点地图，每页都有入口通到自习室。

## 默认就不留痕迹

- **不要账号。** Lamplit 从不问你是谁。名字就是你自己输入的那个。
- **什么都不保存。** 服务器不在任何地方写下 IP 地址、名字或记录。你的名字、外观和国旗只存在于你当前的连接里；连接断开后再保留 30 秒，方便你回到原来的座位，之后就没了。
- **国旗由你决定。** 默认关闭，打开后显示的是 Cloudflare 看到的你所在的国家，不做任何定位查询。
- **不追踪。** 没有统计分析，没有 cookie，没有第三方脚本。页面只从自己的地址加载，严格的内容安全策略（CSP）写得明明白白。
- 你的设置（名字、外观、计时、音量）只存在你自己的浏览器里。

## 自己部署一个

Lamplit 完全跑在 **Cloudflare 免费套餐**上：一个 Worker 提供页面和房间，每个房间是一个带自己 SQLite 存储的 [Durable Object](https://developers.cloudflare.com/durable-objects/)。你需要 [Node.js 22](https://nodejs.org/) 或更新的版本，以及一个 Cloudflare 账号。别的什么都不用装：Lamplit 没有任何依赖。

**一条命令：**

```sh
npm run deploy        # 或者：node app/deploy.mjs
```

它会向你要一个 API 令牌，并给出一个链接，打开就是 Cloudflare 的令牌页面，需要的两项权限（Workers Scripts: Edit、Account Settings: Read）已经填好。粘贴令牌（不会显示，也不会保存），起个名字，大约一分钟后它会打印出你的地址：`https://<名字>.<你的子域>.workers.dev`。以后改了代码再运行一次就行，房间不受影响。

在 Mac 上可以直接双击 **Deploy.command**，Windows 上双击 **Deploy.cmd**。

**其他方式：** 上面的 **Deploy to Cloudflare** 按钮，或者用 [`wrangler.jsonc`](wrangler.jsonc) 运行 `npx wrangler deploy`。[DEPLOY.md](DEPLOY.md) 里有每种方式的说明，还有绑定自己的域名、每日上限、更新和删除。

**在本机运行：**

```sh
npm start             # http://127.0.0.1:8080/
node app/serve.mjs --host 0.0.0.0   # 让同一 Wi-Fi 下的手机也能进来
```

用两个浏览器打开，就能看到彼此坐下。房间存在内存里，停掉就没了。

## 在你自己的网站上用这些房间

页面放在你自己的网站上，只部署房间：

```sh
node app/deploy.mjs --rooms-only --allowed-origins https://your-site.example
```

然后让页面的 `mode.js` 指向它们：

```js
export default { live: { rooms: "https://lamplit-rooms.your-subdomain.workers.dev", ticket: null, signin: null } };
```

如果只想让你网站上已登录的会员坐下（旁观照样开放），给房间设一个票据密钥（`--ticket-secret ask`），再让你的网站用它签发短期票据。格式和一段十来行的签发代码见 [DEPLOY.md](DEPLOY.md#sitting-down-only-for-your-members)。[skillbay.dev](https://skillbay.dev/play/lamplit/) 就是这样运行的。

## 改成你自己的

几乎所有东西都在 [`app/config.js`](app/config.js) 里：名字和下面那句话、房间和每个房间的座位数、计时预设、大家可以选的科目、鼓励的种类，以及默认音量。

- 一个房间就是一个模块（[`app/room-library.js`](app/room-library.js) 和另外两个），负责搭出房间、灯光、摆设、天气和座位列表。新房间就是一个结构相同的新模块，再在 `config.rooms` 里加一项。
- 小人、外观和姿势在 [`app/people.js`](app/people.js)；声音和收音机在 [`app/sound.js`](app/sound.js)；卡片界面在 [`app/ui.js`](app/ui.js) 和 [`app/style.css`](app/style.css)。
- 房间的限制（每分钟鼓励次数、断线保座时间、每个房间的旁观人数）在 [`app/protocol.js`](app/protocol.js) 的 `LIMITS` 里。

## 怎么搭起来的

| 文件 | 作用 |
| --- | --- |
| `app/index.html`、`style.css`、`config.js`、`mode.js` | 页面、卡片、设置，以及这一份是不是在线版 |
| `app/main.js`、`ui.js` | 启动、房间、镜头、坐下、计时循环、在线连接、VR；所有浮层 |
| `app/hall.js` | 渲染器、辉光和最后一道调色，以及各房间共用的工具 |
| `app/room-*.js` | 三个房间 |
| `app/people.js` | 小人、外观、姿势、名牌和鼓励 |
| `app/timer.js`、`names.js`、`sim.js` | 按真实时间走的计时器、名字过滤，以及模拟的示例房间 |
| `app/sound.js` | 环境声和收音机（Web Audio） |
| `app/protocol.js`、`net.js` | 通信协议和限制（两端共用），以及页面的在线客户端 |
| `app/hub.js` | 一个房间的逻辑和大厅，本身不做任何 I/O，所以测试和两种宿主跑的是同一份代码 |
| `app/worker.mjs` | Cloudflare 宿主：房间、大厅和每日上限各用一个 Durable Object |
| `app/serve.mjs` | 在你自己机器上提供同样的路由，自带一个小型 WebSocket 服务器 |
| `app/pages.mjs` | 计时器页面和站点地图 |
| `app/deploy.mjs`、`pack.mjs` | 一条命令部署，以及它、`serve.mjs` 和 wrangler 共用的文件打包 |
| `_shared/` | 动画时钟，以及 VR 入口和运行时 |

three.js 0.186.1 和字体在构建或部署时从 npm 下载，用 SHA-512 校验。

## 开发

```sh
npm test              # 计时器、名字、协议、假时钟上的一个房间、大厅、票据
npm start             # 在 http://127.0.0.1:8080/ 上运行页面和在线房间
```

`?room=train` 或 `?room=glass` 打开另一个房间；`?demo=seated` 显示一轮专注进行到第九分钟时坐着的画面。

## 许可和致谢

Lamplit 是自由软件，采用 [GNU Affero 通用公共许可证 v3.0](LICENSE)：你可以运行、修改和分享它；如果你把改过的版本提供给别人使用，也要把你的修改分享出来。three.js 采用 MIT 许可，字体采用 SIL 开放字体许可。

Lamplit 由 [SkillBay](https://skillbay.dev) 制作，在那里它也是一个 [Agent Skill](https://skillbay.dev/skills/study-with-me-rooms-3d)，你的编程代理可以用它搭一个属于你自己的自习室。它的名字、房间、小人和声音都是原创的，与其他任何学习类应用没有关系。
