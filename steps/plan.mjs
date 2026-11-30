// 入口（アプリと取り込みが使う）。中身は core・decompose・optimize に分けてある。
// ここには何も書き足さない。足すときは、それぞれのフォルダに書く（docs/contracts.md）。
export { applyPlan, syncProgress, applyInputs, summary, startStep, finishStep } from './core/task.mjs'
export { makePlan, askProvider, planFromText, PROVIDERS, AUTO_ORDER, detectProviders } from './decompose/plan.mjs'
export { rankSteps, pickNext, SWITCH_DISCOUNT, MIN_SLACK_H } from './optimize/rank.mjs'
