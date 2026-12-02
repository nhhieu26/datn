// Chỉ nhận kết quả của lần gọi mới nhất (bỏ qua kết quả đến muộn của lần gọi cũ)
export function createLatestGuard() {
  let current = 0;
  return {
    next(): number {
      current += 1;
      return current;
    },
    isLatest(id: number): boolean {
      return id === current;
    },
  };
}
