# 念归 / Memora

`念归（Memora）` 是一个可分享的纪念社区，帮助亲属为逝者创建长期保存的纪念空间，并支持亲友访问、追忆、留言与线上祭扫。

当前仓库用于沉淀项目的产品与架构基线文档，作为后续三端落地前的一致约束。

## 当前文档

- [Memora 1.0 PRD](/Users/jyonn/Projects/Apps/Memora/docs/memora-1.0-prd.md)
- [三端协同与领域模型设计](/Users/jyonn/Projects/Apps/Memora/docs/memora-repo-and-domain-design.md)

## 产品定位

- 可分享的纪念社区
- 支持线上祭扫
- 创建者通常是逝者亲属
- 访客主要为亲友关系链
- 三端核心能力一致，网页承载更完整的管理能力

## 后续规划

项目后续将包含以下三个目录，并分别维护各自代码：

- `memora-minigram`：微信小程序
- `memora-frontend`：Web 前端
- `memora-backend`：后端服务

三端目录将各自维护独立的 git 仓库；根目录仓库继续用于沉淀产品、架构与协作基线文档。

在正式开发前，应以 `docs/` 下文档作为产品、权限、接口和信息架构的统一基线。

## Demo 启动

当前已经具备一套可使用的本地 Demo：

1. 启动后端
   - 目录：`memora-backend`
   - 命令：`npm install && npm run reset-data && npm start`
   - 地址：`http://localhost:4000`

2. 启动 Web Demo
   - 目录：`memora-frontend`
   - 命令：`npm install && npm start`
   - 地址：`http://localhost:4173`

3. 打开网页后可直接体验
   - 浏览公开纪念空间
   - 切换 Demo 用户
   - 创建纪念空间
   - 查看空间详情
   - 留言与线上祭扫
   - 生成分享链接
   - 演示管理者与创建者转移相关流程

4. 小程序 Demo 骨架
   - 目录：`memora-minigram/miniprogram`
   - 适合在微信开发者工具中导入查看
   - 默认对接本地后端 `http://127.0.0.1:4000`
