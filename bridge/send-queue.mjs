/**
 * send-queue.mjs —— 一条串行队列（2026-11-15，用户选 A）
 *
 * 桥原来只有一条全局队列：入站那条「等他一轮跑完」的请求会把 her_say 的推送
 * 堵在后面，今天实测堵过 148 秒。现在入站与推送各一条，互不占位。
 *
 * 两种入队：
 *   enqueue       失败只回调 onError，队列继续（入站用：不能因为一条消息坏了停摆）
 *   enqueueStrict 失败抛给调用方（推送用：offset 要停在原地等重试，不能假装成功）
 *
 * 同一实例内部严格串行；不同实例之间互不等待——这正是「两条队列」的全部含义。
 */
export function createQueue({ onError = () => {} } = {}) {
  let tail = Promise.resolve()
  return {
    enqueue(task) {
      tail = tail.then(task).catch(onError)
      return tail
    },
    enqueueStrict(task) {
      const run = tail.then(task)
      tail = run.catch(onError)
      return run
    },
    /** 队尾（测试用：判断是否还有任务没跑完） */
    get tail() {
      return tail
    },
  }
}
