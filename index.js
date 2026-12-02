/**
 * dsh-project 启动壳。
 *
 * 壳只做一件事：运行时动态加载 ./host.js 并挂成子插件。host.js 加载或激活
 * 失败时只报告、停用功能，dsh 照常启动。为什么需要这层：dsh 的 loader 条目
 * 激活失败会被启动审计判死，而插件是最容易被核心升级打坏的部分；把会坏的
 * 代码赶出启动路径，升级出问题时最多丢功能。
 *
 * 约定：
 *  1. 本文件不 import 任何 dsh 核心模块，不读配置，不做 IO。
 *  2. 真正的逻辑全在 host.js。
 *  3. 壳不声明 inject，所以 loader 条目永远 ACTIVE；host.js 自己的依赖由子
 *     fiber 等待，就绪后自动激活。
 *  4. package.json 的 main、dsh.client、exports["./client"] 都指向这里/同目录，
 *     不能改路径：客户端那一半靠 loader 条目名找包。
 *  5. 任何异步都不许漏出未处理的 rejection。
 */

export const name = 'dsh-project'

/** 真实插件模块，相对于本文件。 */
const HOST = './host.js'

/** 报告一次加载失败：插件停用，dsh 继续跑。这个函数自己不许抛。 */
function report(ctx, error) {
  try {
    const detail = error instanceof Error ? (error.stack ?? error.message) : String(error)
    const line = '[dsh-project] host.js 加载失败，插件功能已停用，dsh 继续运行。原因：' + detail
    if (typeof ctx?.logger?.error === 'function') {
      ctx.logger.error('%s', line)
      return
    }
    console.error(line)
  } catch {
    // 报告失败也不能变成新的启动故障点
  }
}

/** 插件入口：同步返回，动态加载丢给后台任务。 */
export function apply(ctx, config) {
  void mount(ctx, config).catch(() => {})
}

/** 动态加载 host.js 并挂成子插件；任何失败只报告，不向外抛。 */
async function mount(ctx, config) {
  let loaded
  try {
    loaded = await import(HOST)
  } catch (error) {
    report(ctx, error)
    return
  }
  let fiber
  try {
    fiber = ctx.plugin(unwrap(loaded), config)
  } catch (error) {
    report(ctx, error)
    return
  }
  if (fiber !== undefined && typeof fiber.await === 'function') {
    void fiber.await().catch((error) => report(ctx, error))
  }
}

/** 与 loader 的 unwrapExports 同形：解掉 default 与 esbuild 的 __esModule 包装。 */
function unwrap(exports) {
  if (exports === null || exports === undefined) return exports
  let value = exports.default ?? exports
  if (value.__esModule) value = value.default ?? value
  return value
}
