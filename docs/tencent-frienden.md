# 腾讯云部署与友间登录

封闭试用域名为 `memora.jyonn.space`。2026-12-12 新增了 DNSPod 默认线路的 A 记录（TTL 600 秒），两台权威服务器均返回目标腾讯云实例地址。已在广州实例的私有目录验收，未启用念归的公网虚拟主机或签发证书，未修改共享 Nginx 配置和友间应用注册。解析生效不代表网站上线。

## 腾讯云与 DNSPod

参考 Sermo 中已有的 Frienden 平行站点部署顺序：先确认目标资源，再增加自己的记录和证书；不改原站、邮箱解析或默认虚拟主机。中国大陆节点先核对 [腾讯云 ICP 备案与接入要求](https://cloud.tencent.com/document/product/243/45097)。

1. 启用公网前核对备案接入、独立发布账户及域名当前解析。不要更改其他站点的记录；无确认的 IPv6 服务不添加 AAAA。如需回滚本次解析，只删除 `memora` 默认线路新增的 A 记录。
2. 使用独立系统用户 memora、发布目录 /srv/memora/current、数据目录 /var/lib/memora 和仅 root 可读的 /etc/memora/web.env。环境变量需包括 NODE_ENV=production、HOST=127.0.0.1、PORT=4173、当前站点的 APP_ORIGIN、独立的 DATABASE_PATH、明确的 RELEASE_STAGE 以及念归自己的邮件配置。优先部署封闭试用并设定负责人白名单。为念归在 /opt/memora/node 使用独立 Node 24，不切换共享服务器的默认 Node。服务启动前会校验配置和数据库权限。
3. 先以 http 站点的 ACME 路径完成证书签发，再启用 [独立虚拟主机](../ops/tencent/memora.nginx.conf)；使用 [systemd 模板](../ops/tencent/memora.service) 管理念归进程。检查配置、验证域名解析和 HTTPS，再开入口。Node 端口只监听环回；确认代理覆盖 X-Real-IP 后才能开启 TRUST_PROXY。不要为申请证书而关掉友间的服务。
4. 发布之前走 [上线检查](launch.md)。回滚先切回上一个发布目录，保留当前数据库及撤销记录；如果需撤销 DNS，只变更本次新增的念归记录。

可在装有 Nginx、OpenSSL 和 Node 24 的 Linux 验收环境中执行 `NGINX=/usr/sbin/nginx npm run test:proxy`。它从仓库模板生成临时配置，先跑 `nginx -t`，再用单独的 Nginx 进程和临时证书走完整试用流程。仅占用环回随机端口，不会加载或重载现有站点；它也不替代正式域名上的证书和外网验收。

## 友间（Sermo/Frienden）

念归实现的是友间现有的公开客户端授权码流程，使用 S256 PKCE 和一次性的浏览器会话。不复制其他产品的 Client ID 或凭据。提交一个新的念归客户端，授权范围只选 email，明确批准念归的精确回调：正式 APP_ORIGIN 加 /auth/frienden/callback。若联调需要本机回调，使用独立的测试客户端和明确批准的环回地址，不把生产回调替换成 localhost。

批准后，在念归自己的运行环境配置 FRIENDEN_CLIENT_ID，重启服务才会出现「使用友间登录」。念归只接受已验证邮箱与稳定的友间账号标识，不申请头像、昵称、电话、聊天或通讯录。友间令牌仅用于服务端读取身份，随后尝试撤销；不保存令牌。已有邮箱账号必须先用邮箱验证码登录，再从「我的空间」主动绑定，系统不自动合并。

本地测试用独立模拟端点验证了回调和账户边界，不能替代线上同意页。正式测试需使用批准的念归客户端及测试账号，分别验证拒绝授权、已验证邮箱、同邮箱已有账号绑定和邀请访客免登录访问。
