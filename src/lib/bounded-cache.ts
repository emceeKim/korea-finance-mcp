/**
 * 크기 상한이 있는 응답 캐시.
 *
 * 기존 Map 캐시는 만료된 항목도 같은 키를 다시 읽을 때까지 남아, 여러 지역·기간을 조회할수록
 * 메모리가 계속 늘었다 (운영 기기는 256MB). 자료 행 수를 기준으로 오래된 것부터 버린다.
 */
export const MAX_CACHED_ROWS = 20_000;

export class BoundedCache<T> extends Map<string, { ts: number; data: T }> {
  private rows = 0;

  constructor(
    private readonly maxRows: number = MAX_CACHED_ROWS,
    private readonly countRows: (data: T) => number = (d) => (Array.isArray(d) ? d.length : 1),
  ) {
    super();
  }

  override set(key: string, entry: { ts: number; data: T }): this {
    this.delete(key); // 다시 넣어 가장 최근 항목으로 만든다
    super.set(key, entry);
    this.rows += this.weigh(entry);
    for (const oldest of this.keys()) {
      if (this.rows <= this.maxRows || oldest === key) break; // 방금 넣은 항목은 남긴다
      this.delete(oldest);
    }
    return this;
  }

  override delete(key: string): boolean {
    const entry = this.get(key);
    if (entry) this.rows -= this.weigh(entry);
    return super.delete(key);
  }

  override clear(): void {
    this.rows = 0;
    super.clear();
  }

  private weigh(entry: { data: T }): number {
    return this.countRows(entry.data) + 1; // 빈 결과도 1로 센다
  }
}
