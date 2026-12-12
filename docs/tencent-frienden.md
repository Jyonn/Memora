# 腾讯云部署与友间登录

封闭试用域名为 `memora.jyonn.space`。2026-12-12 新增了 DNSPod 默认线路的 A 记录（TTL 600 秒），两台权威服务器均返回目标腾讯云实例地址。已在广州实例的私有目录验收，未启用念归的公网虚拟主机或签发证书，未修改共享 Nginx 配置和友间应用注册。解析生效不代表网站上线。

## 腾讯云与 DNSPod

参考 Sermo 中已有的 Frienden 平行站点部署顺序：先确认目标资源，再增加自己的记录和证书；不改原站、邮箱解析或默认虚拟主机。中国大陆节点先核对 [腾讯云 ICP 备案与接入要求](https://cloud.tencent.com/document/product/243/45097)。

1. 启用公网前核对备案接入、独立发布账户及域名当前解析。不要更改其他站点的记录；无确认的 IPv6 服务不添加 AAAA。如需回滚本次解析，只删除 `memora` 默认线路新增的 A 记录。
2. 使用独立系统用户 memora、发布目录 /srv/memora/current、数据目录 /var/lib/memora 和仅 root 可读的 /etc/memora/web.env。环境变量需包括 NODE_ENV=production、HOST=127.0.0.1、PORT=4173、当前站点的 APP_ORIGIN、独立的 DATABASE_PATH、明确的 RELEASE_STAGE 以及念归自己的邮件配置。优先部署封闭试用并设定负责人白名单。为念归在 /opt/memora/node 使用独立 Node 24，不切换共享服务器的默认 Node。服务启动前会校验配置和数据库权限。
3. 先以 http 站点的 ACME 路径完成证书签发，再启用 [独立虚拟主机](../ops/tencent/memora.nginx.conf)；使用 [systemd 模板](../ops/tencent/memora.service) 管理念归进程。检查配置、验证域名解析和 HTTPS，再开入口。Node 端口只监听环回；确认代理覆盖 X-Real-IP 后才能开启 TRUST_PROXY。不要为申请证书而关掉友间的服务。
4. 发布之前走 [上线检查](launch.md)。回滚应用时保留当前数据库及撤销记录，并核对候选版本认识当前删除规则。开始使用后台删除后，不得直接回滚到不识别 `deleted_at` 的旧版，否则待清理空间可能重新出现。若没有兼容版本，请先停止对外服务并修复。撤销 DNS 时只变更本次新增的念归记录。

可在装有 Nginx、OpenSSL 和 Node 24 的 Linux 验收环境中执行 `NGINX=/usr/sbin/nginx npm run test:proxy`。它从仓库模板生成临时配置，先跑 `nginx -t`，再用单独的 Nginx 进程和临时证书走完整试用流程。仅占用环回随机端口，不会加载或重载现有站点；它也不替代正式域名上的证书和外网验收。

如需查看同一提交在云端的实际页面，在独立验收目录运行 `npm run rehearse`，只用 SSH 将远端 `127.0.0.1:4187` 转发到本机 `127.0.0.1:4187`，不要接入公网 Nginx。首页和示例可直接打开；管理流程只接收终端列出的合成邮箱，验证码只写入验收终端。不能公开空间、发送邮件或使用友间正式登录；重启即丢弃内存数据。离开验收会话时停止进程，此入口不用于正式试用。

## 友间（Sermo/Frienden）

念归实现的是友间现有的公开客户端授权码流程，使用 S256 PKCE 和一次性的浏览器会话。不复制其他产品的 Client ID 或凭据。提交一个新的念归客户端，授权范围只选 email，明确批准念归的精确回调：正式 APP_ORIGIN 加 /auth/frienden/callback。若联调需要本机回调，使用独立的测试客户端和明确批准的环回地址，不把生产回调替换成 localhost。

在 [友间应用管理](https://frienden.jyonn.space/app/menu?panel=more-apps/oauth-applications) 提交未占用的客户端 ID（建议 `memora`）、显示名 `念归 Memora`、正式回调 `https://memora.jyonn.space/auth/frienden/callback`、只选 `email`。用途填写「使用已验证邮箱登录与绑定念归，不申请手机号、头像、聊天或通讯录」。通过友间审核后运行 `npm run check:frienden -- https://memora.jyonn.space memora`（替换为获批 ID）。它只读检查这一请求能否通过友间的公开元数据接口，不发起用户授权，也不能证明真实用户已完成登录。

批准后，在念归自己的运行环境配置 FRIENDEN_CLIENT_ID，重启服务才会出现「使用友间登录」。念归只接受已验证邮箱与稳定的友间账号标识，不申请头像、昵称、电话、聊天或通讯录。友间令牌仅用于服务端读取身份，随后尝试撤销；不保存令牌。已有邮箱账号必须先用邮箱验证码登录，再从「我的空间」主动绑定，系统不自动合并。

本地测试用独立模拟端点验证了回调和账户边界，不能替代线上同意页。正式测试需使用批准的念归客户端及测试账号，分别验证拒绝授权、已验证邮箱、同邮箱已有账号绑定和邀请访客免登录访问。
