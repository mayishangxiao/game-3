/**
 * 「哪几格该画边界线」的纯几何计算（v3.6：只算**外轮廓**）。
 *
 * 背景（v3.4 → v3.6 的演进，别把结论搞反）：
 *
 * - v3.4：甲方实拍「走着走着突然不能动，看不出为什么」。当时那圈描边一条都没画在
 *   外边框上（循环从 `x=1 / y=max(1, sky_rows)` 起），而 `map_ch00_tp_city` 的外圈
 *   瓦片与街面同为 `#6B6489`，单屏地图上就等于一圈隐形墙。改法是**沿可走格画**，
 *   凡是邻居是实心就画一条 —— 外框、远景带交界、城墙缺口全部自动出现。
 * - v3.6：甲方反馈「移除多余内容，只保留边框」。沿可走格画的副作用是**每一栋房子、
 *   每一段围墙、每一块石头都被勾了一圈亮线**，整张图看着像被人用荧光笔描过一遍，
 *   反而盖住了美术本身。所以基准再收一层：只画**可通行区域的外轮廓**。
 *
 * 「外轮廓」的判定用极值法，不需要做轮廓跟踪：
 * - 每一列里，最上面那格可走 → `up`；最下面那格可走 → `down`；
 * - 每一行里，最左边那格可走 → `left`；最右边那格可走 → `right`。
 *
 * 这样得到的正好是「能走的那片地方」的外框：内部的房屋、围墙、石块一块都不会被勾，
 * 而地图四边、海岸线、城墙缺口这些**玩家会撞上去的地方**仍然有线。凹形区域也成立
 * （内凹处由对应行/列的极值格自然补上），不需要额外分支。
 *
 * 越界算实心：贴着地图边缘的可走格也画一条，等于告诉玩家「到这里是尽头」。
 */
export type EdgeSide = 'up' | 'down' | 'left' | 'right';

export interface WalkEdge {
  /** 可走格的列号 */
  x: number;
  /** 可走格的行号 */
  y: number;
  /** 这一格的哪条边朝外（该往那条边画线） */
  side: EdgeSide;
}

/**
 * 列出所有需要画外轮廓线的「可走格 + 边」。
 *
 * @param solid 碰撞矩阵，`true` = 挡住
 * @param skyRows 顶部留空的行数（这几行是透明的远景带，不参与判定；
 *                远景带正下方那行可走格仍然会画出 `up`，那是玩家会撞上去的地平线）
 */
export function borderEdgeHints(
  solid: readonly (readonly boolean[])[],
  skyRows = 0,
): WalkEdge[] {
  const rows = solid.length;
  const cols = rows > 0 ? solid[0].length : 0;
  const sky = Math.max(0, Math.min(Math.floor(skyRows) || 0, rows));
  const blocked = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= cols || y >= rows) return true;
    return solid[y][x] === true;
  };

  const out: WalkEdge[] = [];
  const seen = new Set<string>();
  const push = (x: number, y: number, side: EdgeSide): void => {
    const key = `${side}:${x}:${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ x, y, side });
  };

  // 逐列：最上 / 最下的可走格
  for (let x = 0; x < cols; x++) {
    let top = -1;
    let bottom = -1;
    for (let y = sky; y < rows; y++) {
      if (blocked(x, y)) continue;
      if (top < 0) top = y;
      bottom = y;
    }
    if (top < 0) continue;
    push(x, top, 'up');
    push(x, bottom, 'down');
  }

  // 逐行：最左 / 最右的可走格
  for (let y = sky; y < rows; y++) {
    let left = -1;
    let right = -1;
    for (let x = 0; x < cols; x++) {
      if (blocked(x, y)) continue;
      if (left < 0) left = x;
      right = x;
    }
    if (left < 0) continue;
    push(left, y, 'left');
    push(right, y, 'right');
  }

  return out;
}
