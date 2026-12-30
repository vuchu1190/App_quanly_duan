// Nạp dữ liệu cho màn hình (v3.6) – MỌI màn hình dùng hàm này, không tự viết useEffect + fetch.
//  Đổi dự án / bộ lọc nhanh: kết quả của lần trước về muộn bị bỏ, không ghi đè lần sau.
//  loading, err: bảng hiện "Đang tải…" / "Không tải được" thay vì "Trống" (truyền vào DataTable load={…}).
import { useEffect, useState } from 'react'
import { App as AntApp } from 'antd'

export type Load = { loading: boolean; err?: string; retry: () => void }

/** run: hàm nạp, để false / null khi chưa đủ điều kiện (chưa có dự án). apply: nhận kết quả. Đổi deps thì nạp lại. */
export function useLoad<T>(run: (() => Promise<T>) | false | null | undefined | '', deps: any[], apply: (x: T) => void): Load {
  const { message } = AntApp.useApp()
  const [st, setSt] = useState<{ loading: boolean; err?: string }>({ loading: !!run })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!run) { setSt({ loading: false }); return }
    let live = true
    setSt({ loading: true })
    run().then(
      (x) => { if (live) { apply(x); setSt({ loading: false }) } },
      (e) => { if (live) { setSt({ loading: false, err: e.message }); message.error(e.message) } },
    )
    return () => { live = false }
  }, [...deps, tick])
  return { ...st, retry: () => setTick((n) => n + 1) }
}
