# 机动车发票查验助手

Windows 下逐张核对机动车销售统一发票。程序提取票面信息，用户在税务官网手动填写验证码。按批次保存进度、查验结果、合并件和台账。

把 PDF 或文件夹拖到 start.cmd。暂停按 F8，等台账保存后再退出。恢复时双击批次内的“继续查验.cmd”。详见[使用说明](使用说明.md)。

## 新电脑配置

1. 安装 Microsoft Edge 和 Node.js（本机使用 24），在项目根目录运行 npm ci。
2. 使用 Codex 桌面运行环境。Python 路径为 %USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe，需有 pypdf、pypdfium2、Pillow、numpy 和 lxml。
3. 台账使用 Codex 提供的 @oai/artifact-tool。首次克隆后，在项目根目录的 PowerShell 中创建本机目录联接。

~~~powershell
New-Item -ItemType Junction -Path ledger/node_modules -Target "$HOME\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules"
~~~

## 离线测试

~~~powershell
node test.js
node continuous.test.cjs
$py = "$HOME\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
& $py batch_workspace_test.py
# 以下集成测试需要本地已有一个至少包含两张可匹配原票和查验结果的批次
& $py audit_test.py
~~~

## 维护

入口为 verify.js，查验流程在 src/windows，批次管理见 batch_workspace.py，票面提取和复核见 extract.py、audit_merge.py，台账生成见 ledger。上游组件见[第三方说明](THIRD_PARTY.md)。

Git 只跟踪指定源码、文档和依赖清单。新增源码时同步更新 .gitignore。原票、批次、台账和运行库仅保存在本机，迁移数据需单独备份。不要在项目目录使用 git clean -fdx。
