/**
 * Side Panel 空态时段桶（纯函数）。
 * 日历问候场景兜底复用本模块；文案池见 calendar-greeting。
 */

/** 本地时段桶（按小时，闭开区间语义见 resolve）。 */
export type TimeOfDayPeriod =
  | 'morning' // 清晨—午前
  | 'afternoon' // 午后
  | 'evening' // 傍晚—入夜前
  | 'night' // 深夜—凌晨

/**
 * 按本地小时划时段。
 * 05–11 morning · 12–16 afternoon · 17–21 evening · 其余 night。
 */
export function resolveTimeOfDayPeriod(now: Date = new Date()): TimeOfDayPeriod {
  const hour = now.getHours()
  if (hour >= 5 && hour < 12) {
    return 'morning'
  }
  if (hour >= 12 && hour < 17) {
    return 'afternoon'
  }
  if (hour >= 17 && hour < 22) {
    return 'evening'
  }
  return 'night'
}
