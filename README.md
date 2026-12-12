# 念归 · Memora

念归是一个安静的家庭纪念空间。家人可以留下一个名字、照片和故事；亲友拿到邀请就能回来看看、点灯或写一段回忆。

## 本地预览

需要 Node.js 24+。在项目根目录运行：

    npm ci
    npm start

打开 <http://localhost:4173>。本地验证码显示在运行服务的终端，不发送邮件；本地预览默认只监听环回接口。数据库位于不纳入 Git 的 data 目录。示例人物和故事都是虚构的。

## 检查

    npm test
    npm run test:browser

第一条检查服务端权限、邀请失效、图片处理、留言审核和导出。第二条使用已安装的 Chrome，执行两个独立浏览器身份的真实操作，覆盖桌面和 320/390 像素移动宽度、键盘导航以及 axe 可访问性检查。截图输出到 test-results；可用 SCREENSHOT_DIR 指定其他目录。

## 发布前

参阅 [上线与运维](docs/launch.md)、[腾讯云和友间登录](docs/tencent-frienden.md) 和 [产品与设计基线](docs/design.md)。不能把本地预览直接开到公网；正式配置强制使用 HTTPS 和真实邮件设置，可先运行 `npm run check:config` 做离线检查。

正式分工是 `memora.jyonn.space`（GitHub Pages）与 `api.memora.jyonn.space`（腾讯云）。默认发布筹备页、虚构示例和开放前隐私说明，不提供登录或资料提交。账户和真实纪念空间仍由腾讯云应用处理。见 [域名分工与切换顺序](docs/domain-split.md)。

## 首页素材

见 [三套视觉提案与素材说明](docs/visual-directions.md)。窗边旧照片的提示主题为「晨光中的木窗、玻璃瓶与绿枝、叠放的旧照片与亚麻布；自然的编辑摄影，不出现人物、文字或仪式元素」。
