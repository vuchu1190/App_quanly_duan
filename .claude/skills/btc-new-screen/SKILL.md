---
name: btc-new-screen
description: Dùng khi thêm hoặc sửa màn hình, form phiếu, báo cáo trong web app Ban Thi công (BTC) ở thư mục web/src.
---

# Thêm / sửa màn hình BTC

Mục tiêu: màn hình mới trông và thao tác giống hệt màn hình cùng loại đang có. Màn hình mới hoặc đổi luồng thao tác → làm mockup với dữ liệu mẫu ngành đá và chờ tôi duyệt trước khi code.

## 1. Chọn màn hình mẫu để bắt chước
| Loại | Mẫu |
|---|---|
| Danh sách phiếu | `pages/stock/StockList.tsx` |
| Form phiếu có dòng chi tiết | `pages/stock/StockForm.tsx`, `pages/cash/CashForm.tsx` |
| Báo cáo | `pages/reports/StockReport.tsx` |
| Danh mục đơn giản | `pages/catalog/SmallCatalogs.tsx` |
| In phiếu | `pages/print/PrintPage.tsx` |
Đọc mẫu trước, giữ cùng bố cục, cột, nút, màu.

Giao diện v4.0:
- Khung: `<div className="panel">` → `PageHeader` (tên, mô tả một dòng, `help` cho giải thích dài, `tag` trạng thái, `back` ở form) → `HotkeyBar` → `Stats` (nếu có) → `FilterBar` → `DataTable`. Khoảng cách do `.panel` lo, không tự đặt margin.
- Một nút `primary` mỗi màn hình. Danh sách: `<HotkeyBar list>` (F1 F2 F8 tự xuống thanh đáy). Form: `<HotkeyBar save={đang sửa}>` hoặc `VoucherFormKeys` (điện thoại: nút xuống đáy).
- Màu, cỡ chữ chỉ lấy từ `theme.ts` và biến ở đầu `index.css`; không viết mã màu mới trong trang. Nhãn: green xong, blue đang làm, gold / orange chú ý, red trễ, hỏng. Thanh %: `PctBar`.
- Danh sách phiếu khai `card={(r) => …}` ở `DataTable` để điện thoại hiện dạng thẻ. Khối nội dung: `className="card"`; ẩn / hiện theo máy: `d-only`, `m-only`.

## 2. Dùng lại, không viết mới
- Component (`components.tsx`): `PageHeader`, `Stats`, `FilterBar`, `PctBar`, `StatusTag`, `ExcelButton`, `VoucherActions`, `AuditFooter`, `ItemSelect`, `ZoneSelect`, `WiPicker`, `NumInput` (mọi ô số, tiền thêm `money`), `CatalogSelect` / `ExpenseSelect` / `PopupFoot` (`quickadd.tsx`: ô chọn danh mục có + Thêm mới), `useDraft` (`lib/draft.ts`: giữ phiếu mới nhập dở), `CopyButton`, `LinesTable` + `LinesFoot` (dòng phiếu, tự thành thẻ trên điện thoại), `ImageField`, `Thumbs`, `NoProject`.
- Ngữ cảnh: `useApp()` (dự án đang chọn), `useLookups()` (vật tư, đơn vị, tổ đội, phân khu).
- Định dạng (`lib/format.ts`): `fmtMoney`, `fmtQty`, `fmtDate`, `toISO`; đọc số gõ tay / dán Excel dùng `parseNum`.
- Hằng số (`lib/constants.ts`): trạng thái, vai trò, loại phiếu – thêm vào đây nếu cần, không viết cứng trong trang.
- Đọc dữ liệu nhiều dòng dùng `fetchAll` (`lib/supabase.ts`) để không bị cắt ở 1.000 dòng; phải có `.order()` theo cột không trùng (`id`, `line_id`) ở cuối, không thì trang sau có thể lặp / sót dòng. `fetchBig`: như trên nhưng tải các trang cùng lúc.
- Nạp dữ liệu màn hình: `useLoad` (`lib/load.ts`) rồi truyền `load={load}` vào `DataTable` (bảng thường: `{...loadProps(load)}`). Không tự viết `useEffect` + `.then(setRows)`: đổi dự án nhanh sẽ lẫn số liệu, mất mạng sẽ hiện "Trống".
- Ô tìm, ô chọn: `hit(chữ gõ, ...các cột)` và `filterOption={optFilter}` / `filterTreeNode={optFilter}` (`lib/text.ts`), gõ không dấu.
- Form có Sửa: `useEditMode` (đã gồm hỏi khi rời màn hình); form không dùng nó thì gọi `useLeaveGuard(đang sửa dở)` (`lib/leave.ts`). Tự chuyển trang sau khi Ghi → gọi `passLeave()` trước `nav()`.
- Ghi đầu phiếu + nhiều dòng: một hàm DB (như `voucher_save`, `po_save`), không ghi từng dòng từ web.
- Bộ Excel nặng: chỉ `await import('xlsx')` trong hàm, không import đầu file.
- Nút Ghi chống bấm trùng: `HotkeyBar` đã khóa F3; nút Ghi đặt riêng thì bọc `useSingleFlight` (`hotkeys.tsx`).
- Chỉ tạo component mới khi không có cái tương tự; nếu dùng ở 2 nơi trở lên thì đưa vào `components.tsx`.

## 3. Gắn vào app
- Khai trang bằng `page(() => import('./pages/...'))`, thêm `Route` (bọc `see('phân hệ')`) và mục menu trong `Shell.tsx`; điều kiện `perm('phân hệ', 'view')` phải khớp đúng policy ở DB.
- Quyền thật nằm ở DB; nếu cần đổi quyền → dùng skill `btc-db-change`.
- Báo cáo: có bộ lọc kỳ (DatePicker range) và nút xuất Excel như mẫu; tính tổng ở DB khi dữ liệu lớn.

## 4. Tự kiểm tra
- Thu hẹp trình duyệt cỡ điện thoại (~380px): bảng cuộn ngang được, nút bấm được.
- Thử: chưa chọn dự án, không có dữ liệu, nhập số âm / để trống ô bắt buộc, đăng nhập vai trò không có quyền.
- Số tiền 1.234.567, KL có đơn vị, ngày dd/mm/yyyy.
- `cd web && npm run build && npm run lint` không lỗi.

## 5. Bàn giao
File hoàn chỉnh, liệt kê file đã sửa, cách kiểm tra trên `npm run dev`. Kết thúc: Đã làm / Cách kiểm tra / Còn tồn.
