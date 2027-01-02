# 一色三麻

三人一色麻将网页版。规则见 [docs/RULES.md](docs/RULES.md)，线下原始规则见 [docs/original_rules.md](docs/original_rules.md)。

## 运行

需要 Node.js 24 以上。

```sh
npm install
npm run build
npm start          # http://localhost:3000，可用 PORT 环境变量改端口
```

三个人用浏览器打开同一地址，一人创建房间，其余两人输入房间码加入。同一浏览器共用一个 cookie 身份，单机测试请用不同浏览器或无痕窗口。房间保存在内存中，重启服务器会清空。

## 开发

```sh
npm run dev         # 服务端，改动自动重启
npm run dev:client  # 前端热更新，http://localhost:5173
npm test
npm run typecheck
```

## 结构

- `src/shared/`：牌编码、通信类型、动画时长
- `src/server/`：`shape` 拆牌与听牌，`yaku` 役种，`points` 点数表，`settle` 结算与击飞，`game` 对局状态机，`room` 房间与限时，`hub` 连接
- `src/client/`：`scene` 牌桌（平面俯视），`hud` 手牌与按钮，`result` 结算画面，`lobby` 大厅
- `public/tiles/`：牌面素材（来源见其中的 README）

## 许可

Copyright (C) 2027 SoreHait

本项目以 [GNU AGPL v3](LICENSE) 发布：修改后分发，或架设成网站供他人使用时，须向使用者提供对应的完整源码。

第三方素材按各自的许可使用：牌面为 CC0（见 [public/tiles/README.md](public/tiles/README.md)），字体为 SIL OFL 1.1。
