# 念归 / Memora 三端协同与领域模型设计

## 1. 文档目标

本文档用于约束 `memora-minigram`、`memora-frontend`、`memora-backend` 三端在产品结构、接口契约和核心领域模型上的一致性，避免后续各端分裂演进。

## 2. 项目结构建议

当项目正式进入搭建阶段时，根目录应包含以下三个子目录：

- `memora-minigram`
- `memora-frontend`
- `memora-backend`

建议根目录继续保留：

- `docs/`：产品、架构、API、设计规范文档

说明：

- 三端应分别维护各自代码和提交节奏
- 根目录仓库不直接托管三端源码，三端以独立 git 仓库存在于对应子目录中
- 产品规则、接口约定和领域模型应先以根目录文档统一
- 如果后续采用独立仓库或子模块方案，也应保持本文档定义的统一边界

## 3. 三端职责边界

## 3.1 memora-minigram

适用场景：

- 从微信分享直接进入
- 高频轻访问
- 快速留言和祭扫
- 轻量创建纪念空间

优先能力：

- 微信登录与绑定
- 空间浏览
- 留言簿
- 祭扫动作
- 分享卡片

约束：

- 保持核心能力闭环
- 避免过重编辑器和复杂管理台体验

## 3.2 memora-frontend

适用场景：

- 深度维护
- 较复杂内容编辑
- 成员和权限管理
- 高风险操作确认

优先能力：

- 完整空间设置
- 批量媒体管理
- 帖子管理
- 管理者维护
- 创建者转移
- 日志和审核视图

## 3.3 memora-backend

核心职责：

- 用户体系与认证鉴权
- 纪念空间领域服务
- 内容发布与媒体管理
- 权限和可见性控制
- 内容审核和举报
- 分享与访问记录
- 审计日志

## 4. 统一领域模型

## 4.1 User

表示平台账户。

建议字段：

- `id`
- `nickname`
- `avatar_url`
- `mobile`
- `wechat_open_id`
- `wechat_union_id`
- `status`
- `created_at`
- `updated_at`

说明：

- `wechat_open_id` 可能随渠道变化，需结合业务场景设计
- 统一以平台账号为主，不以微信身份直接代替主用户

## 4.2 MemorialSpace

表示一个逝者纪念空间，是系统最核心聚合根。

建议字段：

- `id`
- `creator_user_id`
- `visibility`
- `status`
- `slug` 或短码
- `primary_photo_id`
- `cover_photo_id`
- `created_at`
- `updated_at`

枚举建议：

- `visibility`: `public` | `private`
- `status`: `active` | `archived` | `deleted`

## 4.3 MemorialProfile

表示逝者基础资料。

建议字段：

- `space_id`
- `name`
- `title_or_relation`
- `birth_date`
- `death_date`
- `bio`
- `epitaph`
- `location_text`

说明：

- `MemorialSpace` 负责权限与空间生命周期
- `MemorialProfile` 负责逝者具体展示资料

## 4.4 MemorialMember

表示空间成员关系。

建议字段：

- `id`
- `space_id`
- `user_id`
- `role`
- `added_by_user_id`
- `created_at`

枚举建议：

- `role`: `creator` | `manager`

说明：

- 创建者在成员表中也应存在一条显式记录
- 便于统一查询和权限判断

## 4.5 MediaAsset

表示图片等媒体资源。

建议字段：

- `id`
- `space_id`
- `uploader_user_id`
- `type`
- `url`
- `thumbnail_url`
- `caption`
- `shot_at`
- `sort_order`
- `created_at`

枚举建议：

- `type`: `photo` | `cover` | `portrait`

## 4.6 Post

表示纪念帖子。

建议字段：

- `id`
- `space_id`
- `author_user_id`
- `title`
- `content`
- `status`
- `published_at`
- `created_at`
- `updated_at`

枚举建议：

- `status`: `draft` | `published` | `hidden` | `deleted`

## 4.7 Comment

表示帖子下的评论。

建议字段：

- `id`
- `post_id`
- `space_id`
- `author_user_id`
- `content`
- `status`
- `created_at`

## 4.8 GuestbookMessage

表示空间留言簿消息。

建议字段：

- `id`
- `space_id`
- `author_user_id`
- `content`
- `status`
- `created_at`

## 4.9 TributeRecord

表示线上祭扫记录。

建议字段：

- `id`
- `space_id`
- `actor_user_id`
- `tribute_type`
- `message`
- `created_at`

枚举建议：

- `tribute_type`: `light` | `flower` | `incense` | `message`

## 4.10 ShareLink

表示分享入口与传播记录。

建议字段：

- `id`
- `space_id`
- `created_by_user_id`
- `channel`
- `token`
- `expires_at`
- `created_at`

## 4.11 TransferRecord

表示创建者身份转移记录。

建议字段：

- `id`
- `space_id`
- `from_user_id`
- `to_user_id`
- `confirmed_by_user_id`
- `created_at`

## 4.12 AuditLog

表示关键操作审计日志。

建议字段：

- `id`
- `space_id`
- `operator_user_id`
- `action`
- `target_type`
- `target_id`
- `payload`
- `created_at`

## 5. 核心业务规则

## 5.1 空间创建

- 仅注册用户可创建空间
- 每次创建默认生成一条 `MemorialSpace`
- 同时生成对应 `MemorialProfile`
- 同时写入一条 `MemorialMember(role=creator)`

## 5.2 可见性控制

- `public`：任何拥有入口的用户可访问
- `private`：仅创建者、管理者和通过分享链接进入的访客可访问

补充约束：

- 私密空间的访客准入方式为分享链接
- 公开空间允许被搜索引擎收录

## 5.3 管理者机制

- 仅创建者可添加管理者
- 管理者可维护资料、帖子、媒体和留言
- 管理者不能删除空间、不能转移创建者身份

## 5.4 创建者转移

- 目标必须是已注册用户
- 建议目标用户已是当前空间管理者
- 目标用户必须二次确认后转移才生效
- 转移后原创建者自动变更为管理者
- 需要保留历史转移记录

## 5.5 内容安全

- 帖子、留言、寄语统一走审核流程
- 高风险内容状态可落为 `hidden`
- 空间删除采用懒删除，不提供恢复周期
- 其他删除操作优先软删除

## 5.6 空间数量

- 同一用户允许创建多个纪念空间

## 6. API 设计原则

## 6.1 基本约束

- 使用 `/api/v1` 前缀
- REST 风格优先
- 资源命名统一用名词复数
- 分页、筛选、排序参数风格统一

示例：

- `GET /api/v1/memorial-spaces`
- `POST /api/v1/memorial-spaces`
- `GET /api/v1/memorial-spaces/:spaceId`
- `PATCH /api/v1/memorial-spaces/:spaceId`

## 6.2 统一错误模型

建议统一返回：

- `code`
- `message`
- `request_id`
- `details`

常见错误类型：

- `UNAUTHORIZED`
- `FORBIDDEN`
- `NOT_FOUND`
- `INVALID_ARGUMENT`
- `CONFLICT`
- `CONTENT_REVIEW_BLOCKED`

## 6.3 权限原则

- 后端负责最终鉴权
- 前端不可依赖本地角色假设替代接口校验
- 高风险接口要进行操作日志记录

## 7. 建议的 API 资源域

## 7.1 Auth

- 登录
- 登出
- 微信绑定
- 刷新会话

## 7.2 Users

- 获取当前用户信息
- 更新昵称头像

## 7.3 Memorial Spaces

- 创建空间
- 查询我的空间
- 查询空间详情
- 更新空间基础配置
- 切换公开/私密
- 删除空间

## 7.4 Memorial Members

- 添加管理者
- 移除管理者
- 查询成员列表
- 转移创建者

## 7.5 Memorial Profile

- 获取资料
- 更新资料

## 7.6 Media Assets

- 上传图片
- 查询照片墙
- 删除图片
- 调整排序

## 7.7 Posts

- 发布帖子
- 更新帖子
- 查询帖子列表
- 查询帖子详情
- 删除帖子

## 7.8 Guestbook Messages

- 发表留言
- 查询留言列表
- 删除留言

## 7.9 Tribute Records

- 发表祭扫动作
- 查询祭扫记录

## 7.10 Reports

- 举报帖子
- 举报留言
- 举报寄语

## 7.11 Audit Logs

- 查询关键操作日志

## 8. 前后端状态枚举统一建议

以下枚举应由后端集中定义并在三端共享文档：

- 空间可见性
- 成员角色
- 空间状态
- 帖子状态
- 留言状态
- 审核状态
- 祭扫动作类型

## 9. 页面与接口映射建议

### 创建纪念空间页

依赖：

- `POST /memorial-spaces`
- `PATCH /memorial-spaces/:id/profile`

### 空间设置页

依赖：

- `GET /memorial-spaces/:id`
- `PATCH /memorial-spaces/:id`
- `POST /memorial-spaces/:id/visibility`

### 成员管理页

依赖：

- `GET /memorial-spaces/:id/members`
- `POST /memorial-spaces/:id/members`
- `DELETE /memorial-spaces/:id/members/:memberId`

### 创建者转移页

依赖：

- `POST /memorial-spaces/:id/transfer-owner`

## 10. 实施顺序建议

### 第一批实现

- 用户登录与微信绑定
- 创建纪念空间
- 逝者资料
- 照片墙
- 帖子
- 留言
- 祭扫
- 分享

### 第二批实现

- 管理者体系
- 创建者转移
- 举报审核
- 审计日志

### 第三批实现

- 统计体系
- 提醒体系
- 更多空间主题

## 11. 当前待补充决策

以下问题虽然不阻碍初始化，但在正式开发接口前仍建议继续明确：

- 私密空间分享链接是否长期有效，还是支持失效时间
- 私密空间访客是否允许被创建者手动撤销访问
- 懒删除后的物理清理策略和执行周期
- 搜索引擎收录是否需要为部分页面添加结构化元信息

这些问题不会改变当前 `1.0` 基线，但会影响更细的接口与运营策略设计。
