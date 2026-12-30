# Web App Ban Thi công – Hướng dẫn cài đặt (bản MVP)

App gồm 2 phần, giống một cửa hàng: **Supabase** là cái kho (lưu dữ liệu, ảnh, tài khoản đăng nhập), **web** là quầy bán hàng (màn hình mọi người dùng). Kho thuê sẵn trên mạng, quầy chạy trên máy anh/chị hoặc đưa lên mạng sau.

## 1. Tạo kho dữ liệu Supabase (làm một lần, khoảng 10 phút)

1. Vào https://supabase.com, đăng nhập (có thể bằng GitHub), bấm **New project**.
   - Region: **Southeast Asia (Singapore)**.
   - Database password: đặt mật khẩu mạnh và cất giữ (app không cần, chỉ để quản trị).
2. Đợi dự án tạo xong, vào **SQL Editor → New query**:
   - Mở file `supabase/migrations/001_schema.sql`, copy toàn bộ, dán vào, bấm **Run**.
   - Làm tương tự lần lượt với `002_storage.sql`, `003_images_optional.sql`, `004_progress.sql`, `005_admin_users.sql`, `006_voucher_delete.sql`, `007_zone_tree.sql`, `008_drop_drawings.sql`, `009_voucher_rules.sql`, `010_permissions.sql`, `011_numbering.sql`, `012_no_approval.sql`, `013_asset_register.sql`, `014_catalog_delete.sql`, `015_edit_posted.sql`, `016_fiscal_year.sql`, `017_delete_posted.sql`, `018_backup.sql`, `019_purge.sql`, `020_checks.sql`, `021_po_save.sql`. Mỗi file chỉ chạy **một lần**.
3. Vào **Project Settings → API** (hoặc **Connect**), copy 2 giá trị:
   - `Project URL` (dạng `https://xxxx.supabase.co`)
   - `anon public` key (chuỗi dài bắt đầu bằng `eyJ...` hoặc `sb_publishable_...`). Khóa này được phép nằm trong web; dữ liệu đã được khóa theo quyền ở cơ sở dữ liệu.
4. (Tùy chọn) **Authentication → Providers → Email**: tắt "Confirm email" nếu muốn người mới đăng ký là dùng được ngay, không cần bấm link xác nhận.
5. **Chức năng tạo tài khoản (Edge Function)** – để Quản trị tạo tài khoản và đặt lại mật khẩu ngay trong app:
   - **Edge Functions → Deploy a new function → Via Editor**, đặt tên đúng `admin-users`.
   - Xóa code mẫu, dán toàn bộ file `supabase/functions/admin-users/index.ts`, bấm **Deploy**.
   - Vào function vừa tạo → **Details/Settings**, tắt **Verify JWT with legacy secret** (hàm tự kiểm tra người gọi là Quản trị), bấm **Save**.
   - Không cần dán khóa nào: Supabase tự cấp khóa bí mật cho function. Khóa này không bao giờ nằm trong web.
6. **Authentication → Sign In / Providers**: tắt **Allow new users to sign up** (người ngoài không tự đăng ký được; chỉ Quản trị tạo tài khoản).
7. **Authentication → URL Configuration** (để link "Quên mật khẩu" trong email mở đúng web): **Site URL** = `https://btc.thiensongroup.org`; **Redirect URLs** thêm `https://btc.thiensongroup.org` và `http://localhost:5173`. Lưu ý: dịch vụ gửi email mặc định của Supabase chỉ gửi được vài email mỗi giờ; cần nhiều hơn thì cấu hình SMTP riêng, hoặc nhờ Quản trị bấm **Đặt lại mật khẩu**.
8. (Tùy chọn) **Authentication → Sessions**: chỉnh thời gian giữ đăng nhập (mặc định phiên tự gia hạn, CBKT không phải đăng nhập lại liên tục).

## 2. Chạy web trên máy

Cần Node.js 20 trở lên.

```powershell
cd D:\App_quanly_duan\web
copy .env.example .env.local   # rồi mở .env.local, dán URL và anon key
npm install
npm run dev
```

Mở http://localhost:5173.

## 3. Bắt đầu dùng

1. **Tạo tài khoản Quản trị đầu tiên** trên Supabase: **Authentication → Users → Add user → Create new user**, nhập email + mật khẩu, tick **Auto Confirm User**. Tài khoản đầu tiên tự động là **Quản trị**. Đăng nhập web bằng tài khoản này.
2. Quản trị vào **Danh mục → Dự án, vị trí, hạng mục → Thêm dự án**. Kho dự án được tạo tự động.
3. Thêm vị trí và hạng mục, hoặc **Dán từ Excel** cả bảng một lần. Vị trí chia bao nhiêu cấp cũng được: hạ tầng chỉ cần Phân khu → Hạng mục; chung cư có thể Tháp → Tầng → Căn → Phòng → Hạng mục. Nhánh nào cần chia nhỏ thì bấm **Vị trí con**, không cần thì gắn hạng mục luôn. Nhiều tầng giống nhau: làm xong một tầng rồi bấm **Nhân bản** (ví dụ Tầng 05 → Tầng 06…30). Bấm **Tên các cấp** để đặt tên cột báo cáo (Tháp, Tầng, Khu / Căn, Phòng).
4. Quản trị vào **Hệ thống → Người dùng & phân quyền → Tạo tài khoản**: nhập họ tên, email, mật khẩu tạm (có nút tạo ngẫu nhiên), tích **dự án được làm việc** và quyền **Xem / Sửa / Xóa** theo từng phân hệ (xem mục 4b). Bấm sao chép thông tin đăng nhập và gửi cho người dùng; lần đầu đăng nhập họ phải đổi mật khẩu riêng. Quên mật khẩu → Quản trị bấm **Đặt lại mật khẩu**.
5. Nhập danh mục vật tư (**Danh mục → Danh mục vật tư**), tổ đội (**Danh mục khác**). CCDC, tài sản nhập ở **Tài sản & CCDC → Sổ tài sản & CCDC** (từng thẻ hoặc Nhập từ Excel).
6. Số liệu ban đầu của dự án: **Hệ thống → Số dư đầu kỳ** (Quản trị hoặc người có tích Sửa ở Hệ thống), 3 tab: **Tồn kho** (phiếu tồn đầu kỳ: mã vật tư + số lượng), **Quỹ tiền mặt** (số dư quỹ, âm được), **Tài sản & CCDC** (thẻ có nguyên giá, ngày bắt đầu sử dụng, thời gian phân bổ hoặc giá trị còn lại nhập tay). Ví dụ dự án bắt đầu dùng app ngày 01/12/2026: kho có 120 m² Volakas, quỹ còn 8.000.000 đ. Các năm sau **không phải nhập lại** (xem mục 4e).

## 4. Quy tắc đã cài sẵn trong cơ sở dữ liệu

Các quy tắc nằm ở tầng dữ liệu nên không ai lách được qua giao diện:

- Mọi luân chuyển qua Kho dự án, 5 luồng, mỗi luồng một loại phiếu, số tự động theo mẫu ở Hệ thống → Đánh số phiếu (mặc định `12.26-NK-001`, cấp khi Ghi sổ, xem mục 4c):
  1. Nhập kho dự án (Kho tổng → Kho dự án; PO không bắt buộc, hàng không gắn PO hiện ở nhóm "Ngoài PO" của báo cáo Tiến độ cấp hàng)
  2. Xuất thi công (Kho dự án → khu thi công, bắt buộc phân khu + hạng mục + tổ đội)
  3. Trả lại kho dự án (khu thi công → Kho dự án, kể cả hàng lỗi)
  4. Trả kho tổng (Kho dự án → Kho tổng, trừ vào % cấp nếu gắn dòng PO)
  5. Xuất hủy 
- Xóa phiếu kho (từ v2.3): người lập hoặc Quản trị xóa được phiếu Nháp, Đã ghi sổ, Đã hủy (tích chọn rồi bấm F8). Xóa xong không khôi phục, nội dung phiếu vẫn lưu trong Nhật ký. Xóa phiếu nhập có gắn PO thì % cấp của PO tự tính lại.
- **Quỹ tiền mặt và Phiếu bàn giao TS, CCDC: xóa nhiều, sửa nhiều phiếu (từ v3.1)**. Tích chọn được mọi phiếu (Nháp, Đã ghi sổ, Đã hủy).
  - **F8 xóa** các phiếu đã tích, giống phiếu kho: người có tích **Xóa ở Quỹ tiền mặt** xóa được phiếu Nháp, Đã ghi sổ, Đã hủy; người lập (không có tích Xóa) chỉ xóa phiếu Nháp của mình (migration 017). Hộp xác nhận báo tồn quỹ trước / sau khi xóa, quỹ âm chỉ cảnh báo. Ví dụ tồn 8.000.000, xóa phiếu thu 10.000.000 → còn −2.000.000.
  - **F2 khi đã tích phiếu → "Sửa (n)"**: tích ô cần đổi (Ngày, Người nộp / nhận, Lý do, Danh mục chi phí – chỉ áp cho phiếu chi), áp cho mọi phiếu đã tích; ô không tích giữ nguyên. Số tiền, loại thu / chi không sửa hàng loạt (mở từng phiếu). Cần tích Sửa ở Quỹ. Phiếu Đã ghi sổ được ghi sổ lại ngay, Nháp vẫn Nháp, giữ số phiếu. Bỏ qua phiếu Đã hủy và Số dư đầu kỳ. Phiếu lỗi (tháng khóa sổ, đổi ngày sang năm khác) giữ nguyên và được liệt kê lại. Chưa tích phiếu nào thì F2 mở phiếu đang chọn như cũ.
  - **Phiếu bàn giao TS, CCDC** làm tương tự: F8 xóa cả phiếu Đã ghi sổ (cần tích Xóa ở CCDC & Tài sản). Xóa phiếu Đã ghi sổ thì thẻ trả về như trước phiếu, giống Bỏ ghi sổ: về tình trạng cũ, bỏ người giữ, gộp lại thẻ con. Ví dụ giao 2 / 4 máy `CC-0001` → xóa phiếu thì thẻ `CC-0001.1` mất, `CC-0001` lại 4 máy. Thẻ đã có phiếu sau hoặc đã đổi tình trạng ở Sổ thì không xóa được (xóa / sửa phiếu sau trước). F2 "Sửa (n)" đổi hàng loạt Người nhận, Ngày giờ bàn giao, Diễn giải (dòng thẻ giữ nguyên; đổi Người nhận thì người giữ thẻ đổi theo). Cần tích Sửa ở CCDC & Tài sản. Chỉ áp cho phiếu bàn giao, bỏ qua phiếu Đã hủy và phiếu loại cũ.
- Tồn kho được phép âm (từ v2.3), **tồn quỹ tiền mặt cũng được phép âm (từ v2.6)**: ghi sổ / sửa / xóa phiếu làm tồn âm vẫn làm được, app hiện cảnh báo trước.
- **Sửa phiếu đã ghi sổ (từ v2.6)**: mở phiếu (chế độ Xem) → **F2** sửa thẳng, không cần Bỏ ghi sổ → chọn **Ghi sổ** hoặc **Nháp** → **F3** ghi, phiếu về chế độ Xem. Cơ sở dữ liệu làm trọn gói một lần (hàm `voucher_save`): tự bỏ ghi → lưu nội dung mới → ghi sổ lại; bước nào lỗi thì giữ nguyên phiếu cũ (vẫn Đã ghi sổ, nội dung cũ). Phiếu giữ nguyên số. Cần tích Sửa ở phân hệ đó; tháng đã khóa sổ thì F2 mờ. Ví dụ `12.26-NK-001` nhập 275 m² Volakas, thực nhận 270 m²: F2 → sửa 270 → F3, tồn kho tự giảm 5 m². Muốn đưa về Nháp: F2 → chọn Nháp → F3. Không còn nút **Bỏ ghi sổ**, **Hủy phiếu** (phiếu Đã hủy cũ vẫn xem / xóa được, không sửa được).
- **Hỏi lại trước khi ghi phiếu kho (từ v3.4)**, vẫn cho ghi:
  - Tồn kho sẽ âm: cộng **mọi dòng cùng vật tư** trong phiếu. Ví dụ tồn 245 m², xuất 2 dòng × 200 m² → báo còn −155 m². Áp dụng cho mọi loại phiếu (sửa giảm phiếu nhập cũng báo), nút Ghi sổ trên phiếu Nháp và Ghi sổ hàng loạt.
  - Trả lại kho nhiều hơn số tổ đội đã nhận cho hạng mục đó (tổ đội có thể còn hàng từ trước khi dùng app nên không chặn).
  - Trùng **Số phiếu xuất Tổng kho** với phiếu nhập khác (một phiếu có thể chở 2 chuyến nên không chặn).
  - Giống hệt phiếu khác (từ v3.5, chỉ hỏi khi lập phiếu mới): cùng loại, ngày, vật tư, số lượng; xuất thi công / trả lại thì cùng cả tổ đội và hạng mục. App nêu số phiếu, người lập, giờ lập.
  - Phiếu thu chi trùng (từ v3.5.1, chỉ hỏi khi lập phiếu mới): cùng loại, ngày, số tiền, người nộp / nhận; phiếu chi thì cùng cả danh mục chi phí. App nêu lý do ghi ở phiếu kia để đối chiếu.
- **Số phiếu không trùng khi nhiều người ghi cùng lúc**: cơ sở dữ liệu cấp số lần lượt; gặp số phiếu kho đã dùng thì tự nhảy số kế tiếp. Đánh lại số chỉ để lấp số bị nhảy sau khi xóa phiếu.
- **Hai người cùng sửa một phiếu / PO (từ v3.4)**: người ghi sau được báo "vừa được người khác sửa" và không ghi đè; bấm Esc, mở lại để xem nội dung mới.
- **Không lẫn dự án (từ v3.4)**: PO, phiếu kho, phiếu quỹ chỉ dùng được kho, PO, vị trí – hạng mục của chính dự án đó (cơ sở dữ liệu chặn).
- **PO tự tính lại trạng thái (từ v3.4)** khi thêm, sửa khối lượng, xóa dòng: PO 20 m² đã cấp đủ, tăng lên 100 m² → về Đang cấp.
- **% cấp hàng, Còn thiếu (từ v3.4)** tính theo từng dòng PO rồi mới cộng: cấp thừa chỗ này không bù cho chỗ khác đang thiếu. Ví dụ hành lang cần 275 m² chưa cấp, WC cần 20 m² đã cấp 200 → còn thiếu 275 m², % cấp = 20 / 295 = 6,8%. Hết thiếu mà vượt thì hiện số thật (> 100%).
- **Gõ số (từ v3.4)**: `12,5` hay `12.5` đều là mười hai phẩy năm; `1.200` là một nghìn hai trăm; `1.200,5` được. Khối lượng tối đa 2 số lẻ. Ô tiền: dấu chấm luôn là hàng nghìn.
- Không đổi được ngày phiếu sang **năm khác** (dữ liệu năm nào thuộc năm đó): phiếu 20/12/2026 không sửa được thành 02/01/2027.
- Tháng đã khóa sổ: không tạo, sửa, bỏ ghi sổ hay xóa phiếu nào có ngày trong tháng đó (ngoại lệ duy nhất: Quản trị xóa dữ liệu cả dự án, mục 4g).
- Xóa danh mục, dự án, vị trí, hạng mục, PO (từ v2.5): **chưa phát sinh thì xóa được, đã phát sinh thì không xóa** (cơ sở dữ liệu chặn, app báo lý do). Không còn công tắc "Đang dùng" ở danh mục, vị trí, hạng mục (dự án vẫn có).
  - Danh mục vật tư, Danh mục khác (ĐVT, tổ đội, lý do hủy, danh mục chi phí): tích chọn rồi F8, cần tích Xóa ở Danh mục; người tạo mã vật tư tự xóa được mã của mình. Kho: chỉ Quản trị. Ví dụ mã `DA-GR-018` tạo nhầm, chưa lên PO / phiếu → xóa được; mã đã xuất 120 m² cho tổ đội → không xóa.
  - Vị trí / hạng mục: cần tích Xóa ở "Dự án, vị trí, hạng mục"; vị trí phải xóa hết vị trí con và hạng mục trước.
  - Dự án: **chỉ Quản trị** (từ v3.3), khi dự án chưa có PO, phiếu kho, phiếu bàn giao, thẻ tài sản, phiếu thu chi, tiến độ. Xóa kèm vị trí, hạng mục, kho dự án. Dự án đã có số liệu: xem mục 4g.
  - PO: xóa được ở mọi trạng thái nếu chưa có phiếu kho nào gắn PO (kể cả phiếu Nháp); đã có thì Đóng PO. Dòng PO xóa theo.
  - Mọi lần xóa ghi Nhật ký.
- Nhập PO, phiếu kho, phiếu thu chi từ Excel: cột **Mã vị trí** ghi mã đầy đủ từ cấp 1 nối bằng dấu chấm, tối đa 8 cấp (`T1.T05.CH01.WC1`); file cũ ghi cột "Mã phân khu" vẫn nhập được. File mẫu có sheet **Mã vị trí – hạng mục** liệt kê mọi hạng mục của dự án đang chọn để copy mã; mẫu PO lấy mã thật của dự án làm dòng ví dụ (nhập thử được ngay).
- Vị trí nhiều cấp (tối đa 8 cấp): mã vị trí chỉ cần không trùng trong cùng vị trí cha; không tạo được vòng lặp cha – con. PO, phiếu, tiến độ luôn ghi vào một hạng mục; báo cáo cộng dồn lên các cấp trên. % tiến độ của một vị trí chỉ cộng hạng mục đơn vị m². Đổi KL thiết kế thì % của các lần cập nhật đã nhập khối lượng tự tính lại (từ v3.4): 500 / 1.000 m² = 50%, sửa thiết kế còn 500 m² → 100%.
- Không còn bước duyệt (từ v2.3): mọi phiếu (kể cả Trả kho tổng, Xuất hủy, phiếu chi vượt hạn mức, điều chuyển CCDC) ghi sổ ngay khi bấm Ghi sổ.
- Tài sản & CCDC (từ v2.4):
  - **Sổ tài sản & CCDC**: mỗi tài sản / lô CCDC là một thẻ, tạo trực tiếp ở Sổ (F4), mã tự sinh `TS-0001` (tài sản cố định) / `CC-0001` (CCDC). Thẻ tự mang tên, ĐVT, nhóm, model, serial, nguyên giá, chứng từ gốc, nhà cung cấp, thời gian phân bổ…; danh mục chỉ còn vật tư.
  - Sổ hiện thẻ của dự án đang chọn + thẻ ở **Tổng kho** (không thuộc dự án nào).
  - Tình trạng Trong kho / Đang sửa chữa / Hỏng chờ xử lý / Mất / Thanh lý và nơi quản lý: sửa ở thẻ, có ghi Nhật ký. **Đang dùng + người giữ chỉ có qua Phiếu bàn giao.** Đổi tình trạng ở Sổ xong thì phiếu bàn giao trước đó không bỏ ghi sổ được nữa.
  - Giá trị còn lại: có "Thời gian phân bổ (tháng)" thì app tự tính đều theo tháng từ Ngày bắt đầu sử dụng (ví dụ 9.400.000 / 12 tháng = 783.333 / tháng); để trống thì kế toán nhập tay (nút Cập nhật giá trị còn lại). Chỉ để theo dõi nội bộ, không thay sổ kế toán.
  - Xóa thẻ (F8): chỉ thẻ chưa có phiếu nào (nhập nhầm). Đã có phiếu → chuyển Thanh lý.
  - **Phiếu bàn giao**: bắt buộc Người nhận (chọn nhân sự / tổ đội, hoặc gõ tên + SĐT người ngoài) và Ngày giờ bàn giao; ngày phiếu lấy theo ngày giờ bàn giao. Lô CCDC giao một phần: ghi "SL giao" nhỏ hơn số lượng thẻ → app tách thẻ con (giao 2 / 4 máy `CC-0001` → thẻ `CC-0001.1` 2 máy cho người nhận, `CC-0001` còn 2 máy; nguyên giá chia theo tỉ lệ, làm tròn đồng). Đưa phiếu về Nháp hoặc xóa phiếu (từ v3.1) thì gộp lại. Thu hồi = lập phiếu bàn giao lại cho thủ kho.
  - Phiếu loại cũ (Nhận về, Thu hồi, Điều chuyển, Báo hỏng / mất) không tạo mới nữa, phiếu đã có vẫn xem / bỏ ghi sổ được.
- Khóa sổ theo tháng; mở khóa phải ghi lý do. Từ v3.4 tháng đã khóa cũng **không thêm, sửa, xóa cập nhật tiến độ** (vẫn đính thêm ảnh được); **PO không bị khóa** vì PO dở dang còn nhận hàng các tháng sau. Mọi thay đổi ghi vào nhật ký, không ai sửa / xóa được (trừ khi Quản trị xóa dữ liệu cả dự án, mục 4g).

## 4b. Phân quyền dạng tích (từ v2.3)

Không còn vai trò theo chức vụ. Quản trị vào **Hệ thống → Người dùng & phân quyền → Phân quyền**, tích:

- **Dự án được làm việc**: người dùng chỉ thấy dữ liệu các dự án này.
- **Quyền theo phân hệ**: Danh mục · Dự án, vị trí, hạng mục · PO · Phiếu kho · CCDC & Tài sản (gồm Sổ và Phiếu bàn giao) · Quỹ tiền mặt · Tiến độ · Báo cáo · Khóa sổ · Hệ thống.
  - **Xem**: thấy trên menu, xem dữ liệu. **Sửa**: thêm, sửa, ghi sổ. **Xóa**: xóa phiếu (người lập luôn xóa được phiếu Nháp của mình); ở Danh mục và Dự án, vị trí, hạng mục là xóa mục chưa phát sinh (từ v2.5; khi chạy migration 014, ai đang có Sửa được tự tích thêm Xóa).
  - Không có quyền Duyệt: **Sửa** gồm cả ghi sổ, bỏ ghi sổ, hủy phiếu (của mình và của người khác) và cập nhật giá trị còn lại CCDC.
  - Tiến độ: Xóa = sửa / xóa lần cập nhật đã nhập.
  - Hệ thống: Sửa = nhập / sửa **Số dư đầu kỳ** của dự án được làm việc (từ v3.0; trước chỉ Quản trị). Năm tài chính chỉ Quản trị.
- Tích Sửa / Xóa tự tích Xem; bỏ Xem thì bỏ hết quyền của phân hệ đó.
- Gõ thẳng địa chỉ của màn hình không có quyền Xem: app báo "Bạn không có quyền xem màn hình này" (từ v3.6; trước hiện bảng trống).
- Quản trị luôn toàn quyền. **Người dùng & phân quyền** chỉ Quản trị làm (tránh người dùng tự nâng quyền).
- Khi chạy `010_permissions.sql` + `012_no_approval.sql`, vai trò cũ tự đổi sang dấu tích tương đương (ghi trong đầu file; Chỉ huy trưởng được thêm Sửa ở Phiếu kho, CCDC, Quỹ để vẫn bỏ ghi sổ được). Nên mở lại từng người để rà.

## 4c. Đánh số phiếu kho (từ v2.3)

- Mẫu: **Tháng + Ký hiệu + Số thứ tự**, ví dụ `12.26-NK-001`. Số thứ tự đếm lại mỗi tháng, mỗi dự án, mỗi loại phiếu. Hai dự án khác nhau có thể cùng số.
- Sửa ở **Hệ thống → Đánh số phiếu** (cần quyền Sửa ở Hệ thống): kiểu tháng, dấu nối, số chữ số, ký hiệu từng loại phiếu.
- Phiếu **Nháp chưa có số**; số được cấp khi Ghi sổ. Bỏ ghi sổ vẫn giữ số.
- **Đánh lại số**: chọn tháng + loại phiếu → Xem trước → Đánh lại số. Chỉ tháng chưa khóa sổ. Số cũ lưu ở phiếu ("Số cũ…") và trong Nhật ký. Phiếu giấy đã in vẫn mang số cũ.
- Phiếu đã có số trước v2.3 (`NK-DA01-2026-0001`) giữ nguyên, trừ khi bấm Đánh lại số cho tháng đó. PO, phiếu CCDC, phiếu thu chi không đổi cách đánh số.

## 4d. Phím tắt (từ v2.3; chế độ Xem / Sửa và Esc từ v2.6)

Dùng ở mọi menu có bảng hoặc form: Danh mục, Dự án – vị trí, PO, Phiếu kho, Tài sản & CCDC, Quỹ, Tiến độ, Báo cáo, Hệ thống (Người dùng, Năm tài chính, Số dư đầu kỳ, Đánh số phiếu, Khóa sổ, Nhật ký). Ở báo cáo và Nhật ký: F1 xem chi tiết (Tồn kho: mở thẻ kho), F5 hiện / ẩn bộ lọc. Ở Cập nhật tiến độ: F3 Gửi, F4 xóa trắng ô nhập, F2 sửa / F8 xóa lần cập nhật đang chọn. Ở Người dùng: F2 Phân quyền, F4 Tạo tài khoản. Nút ghi sẵn phím (từ v4.0): chỉ hiện nút đang dùng được; nút chính màu xanh ở góc trên bên phải; Xem F1, Sửa F2, Xóa F8 của dòng đang chọn nằm ở thanh dưới đáy màn hình.

Mỗi phiếu / thẻ / PO / mục danh mục có 2 chế độ: **Xem** (ô nhập khóa) và **Sửa**. Mở phiếu có sẵn là ở chế độ Xem; phiếu / thẻ mới (F4) mở thẳng ở chế độ Sửa. Danh mục vật tư: F2 / F3 / Esc trong hộp xem – sửa. Dự án – vị trí – hạng mục: chọn trên cây → F2 sửa ở khung phải → F3; Esc đóng khung. Danh mục khác (ĐVT, tổ đội, lý do hủy, danh mục chi phí, kho): chọn dòng → F2 (hoặc nháy đúp / Enter) → sửa ngay trên dòng → F3; Esc thoát sửa.

| Phím | Ở danh sách | Ở form phiếu |
|---|---|---|
| F1 | Xem phiếu đang chọn | — |
| F2 | Mở phiếu đang chọn để sửa (Quỹ tiền mặt, Phiếu bàn giao: đã tích nhiều phiếu → Sửa hàng loạt) | Chế độ Xem → Sửa (kể cả phiếu đã ghi sổ), con trỏ vào ô đầu |
| F3 | — | **Ghi sổ**, rồi về chế độ Xem. Muốn để nháp thì bấm nút **Lưu nháp** (phiếu đã ghi sổ: nút **Chuyển về nháp**) (từ v4.0) |
| F4 | Tạo mới (Quỹ: cùng loại thu / chi với phiếu đang chọn, mặc định phiếu chi) | Tạo phiếu mới cùng loại |
| F5 | Hiện / ẩn bộ lọc | — |
| F8 | Xóa các phiếu đã tích (chưa tích thì phiếu đang chọn) | Xóa phiếu đang xem |
| F10 | Khóa / mở sổ tháng đang chọn (màn Khóa sổ) | — |
| Esc | — | Đang Xem: về danh sách. Đang Sửa: có thay đổi chưa ghi thì hỏi "Thoát mà không ghi?", rồi về danh sách |
| ↑ ↓ / Space / Enter | Chọn dòng / tích chọn / mở | Enter: sang ô tiếp theo, bôi chọn sẵn nội dung; ở ô cuối dòng vật tư thì thêm dòng |

**Rời màn hình khi đang sửa dở (từ v3.6)**: bấm menu, nút Back, đổi dự án hay đóng trình duyệt cũng hỏi như bấm Esc. Phiếu **mới** được giữ lại nên bấm menu thì đi luôn; **đổi dự án** thì app hỏi, phiếu dở ở lại dự án cũ (không chuyển sang dự án mới).

**Tìm kiếm (từ v3.6)**: mọi ô tìm, ô chọn đều gõ được không dấu, không cần đúng thứ tự. Ví dụ gõ `da volakas` hay `volakas da` đều ra "Đá Volakas".

Trên laptop có phím Fn: bấm Fn + F1… nếu máy không nhận. 

**Trên điện thoại (từ v4.0)**: danh sách phiếu hiện dạng thẻ, chạm để mở; khi nhập phiếu, nút Lưu nháp và Ghi sổ nằm ở đáy màn hình; mũi tên cạnh tên phiếu = Esc; các ô ít dùng (người giao, nhận, diễn giải, ảnh) bấm "Thêm…" mới hiện. Nhập và Xuất Excel chỉ có trên máy tính.

**Danh sách PO (từ v4.0)**: số PO viết gọn (`0014`, rê chuột xem số đầy đủ; bản in và Excel vẫn đầy đủ); nhãn nói thẳng "Trễ 2 ngày", "Cấp vượt PO"; Loại, Số dòng, Người lập xem khi mở PO.

## 4d2. Nhập liệu nhanh (từ v3.5)

- **Nhân bản**: mở phiếu kho, phiếu thu chi hoặc PO → bấm **Nhân bản** → phiếu mới giống hệt, ngày hôm nay. Không chép ảnh, số phiếu xuất Tổng kho (phiếu nhập), ngày cần hàng (PO).
- **Trả lại từ phiếu xuất**: mở phiếu xuất đã ghi sổ → **Trả lại** → điền sẵn tổ đội, vật tư, hạng mục, có cột **Tổ đội còn giữ**; chỉ gõ số lượng trả, dòng để trống thì bỏ qua.
- **Vừa dùng gần đây**: 8 tổ đội, vật tư, hạng mục dùng ở phiếu ghi gần nhất nằm đầu danh sách chọn (có hình đồng hồ), nhớ riêng từng người, từng dự án, trên trình duyệt đó.
- **Giữ phiếu đang nhập dở**: phiếu **mới** (kho, quỹ, PO, bàn giao) chưa ghi mà mất mạng, đóng trình duyệt, chuyển màn hình thì lần sau mở phiếu mới cùng loại, app hỏi **Nhập tiếp** hay **Bỏ**. Giữ 7 ngày trên máy đó; bấm Esc → Thoát là bỏ. Không áp dụng khi sửa phiếu đang có. Chỉ nằm trên máy đang dùng, máy khác không thấy.
- **Tạo danh mục ngay trong phiếu**: cuối danh sách của ô chọn có **+ Thêm mới** (vật tư, đơn vị tính, tổ đội, lý do hủy, danh mục chi phí, kho cấp, hạng mục kèm vị trí). Tên đang gõ được điền sẵn, app gợi ý mã; **F3** ghi thì mục mới được chọn luôn, phiếu giữ nguyên. **Mở danh mục** mở bảng danh mục ở thẻ mới, quay lại thì danh sách tự nạp. Cần tích Sửa ở Danh mục (hạng mục: Sửa ở Dự án, vị trí, hạng mục; kho: chỉ Quản trị). Phiếu bàn giao thiếu thẻ: **Tạo thẻ mới** → ghi thẻ → Esc quay về phiếu, bấm Nhập tiếp.
- **Mạng yếu (từ v3.6)**: PO ghi trọn gói, đứt mạng giữa chừng thì không có PO thiếu dòng, bấm Ghi lại vẫn là PO đó. Không tải được dữ liệu thì bảng báo "Không tải được… Thử lại", không hiện "Trống".
- Danh mục người khác vừa thêm: tự nạp khi quay lại app sau 10 phút, hoặc bấm tải lại trang.
- Kho thêm tay (Danh mục khác → Kho, hoặc trong PO) là **kho cấp hàng**, chọn được ở ô Kho cấp của PO; kho dự án do app tự tạo theo dự án.

## 4e. Năm tài chính (từ v3.0)

- Năm tài chính = năm dương lịch (01/01 – 31/12). **Hệ thống → Năm tài chính** (chỉ Quản trị): F4 tạo năm tiếp theo, F5 tạo năm cũ (chỉ tạo năm liền trước / liền sau), F8 xóa năm đầu / năm cuối chưa có phiếu, PO, tiến độ nào. Khi chạy migration 016, các năm đang có dữ liệu + năm hiện tại được tạo sẵn.
- Ô **chọn năm** ở thanh trên cùng (cạnh ô dự án): danh sách phiếu, PO, báo cáo chỉ lọc trong năm đó (năm hiện tại: mặc định như trước, ví dụ tháng này; năm khác: cả năm). Phiếu, PO, tiến độ mới chỉ chọn được ngày trong năm đang chọn; cơ sở dữ liệu chặn phiếu có ngày thuộc năm chưa tạo. Khóa sổ hiện 12 tháng của năm đang chọn.
- **Số dư tự chuyển sang năm sau**: tồn kho, tồn quỹ cộng dồn từ phiếu đầu tiên, nên tồn đầu năm 2027 luôn đúng bằng tồn cuối năm 2026, kể cả khi sửa lại phiếu năm 2026. Không chép phiếu, không phải bấm lại. Ví dụ 31/12/2026 kho còn 45 m² Volakas, quỹ 3.200.000 đ → báo cáo tháng 01/2027 có tồn đầu kỳ 45 m², 3.200.000 đ. Thẻ tài sản, PO dở dang, danh mục dùng chung mọi năm (PO cấp 60% năm 2026 vẫn nhận tiếp năm 2027, % cấp cộng dồn).
- **Chuyển năm** (F10 ở màn Năm tài chính): tạo năm sau (nếu chưa có) + khóa sổ 12 tháng năm đang chọn của mọi dự án. Năm còn phiếu Nháp thì phải ghi sổ hoặc xóa trước. Cần sửa lại tháng nào thì mở khóa ở **Khóa sổ** (ghi lý do), sửa xong khóa lại.

## 4f. Lưu dữ liệu về PC (từ v3.2)

- **Hệ thống → Dữ liệu → Lưu dữ liệu về PC** (trước v3.3 là menu Sao lưu về PC): mọi tài khoản dùng được, trên **máy tính, bằng Chrome hoặc Edge** (điện thoại không ghi được vào thư mục). F5 chọn thư mục (chọn một lần, trình duyệt nhớ), tích dự án, **F10** sao lưu.
- Mỗi người chỉ sao lưu được dự án mình làm việc và phân hệ có tích **Xem**. **Bản đủ** = có Xem ở PO, Phiếu kho, CCDC & Tài sản, Quỹ, Tiến độ, Hệ thống; thiếu một phân hệ là **bản một phần**, lưu ở thư mục riêng `<mã dự án>_<tên đăng nhập>` để không ghi đè bản đủ.
- Thư mục mỗi dự án, ví dụ `TS-Mas-004`: **`Mo_ho_so.html`** (bấm đúp để xem, không cần mạng: tìm, lọc, xem ảnh, in), `So_lieu.xlsx`, `Anh`, `Ban_cu` (dữ liệu gốc từng ngày, giữ 30 ngày có sao lưu gần nhất). Muốn chép đi nơi khác thì chép **cả thư mục dự án**.
- Lần sau chỉ tải ảnh mới. Ảnh đã về PC không bị xóa, kể cả khi trên web đã xóa. Ví dụ hôm qua có 1.240 ảnh, hôm nay thêm 24 ảnh thì chỉ tải 24.
- Tải xong, cơ sở dữ liệu **đối chiếu số dòng từng loại** với web; lệch thì không ghi nhận. Mỗi lần sao lưu có trong Nhật ký (ai, lúc nào).
- **Nhắc hằng ngày**: Quản trị thấy thanh vàng ở Tổng quan nếu hôm nay còn dự án đang chạy chưa có bản đủ (bản đủ của ai cũng tính). Đây là nhắc, không tự chạy.
- Bản trên PC chỉ để đọc, chưa có nút đưa dữ liệu ngược lên web. Không gồm mật khẩu tài khoản. Hồ sơ có thể có số liệu quỹ: để ở máy có mật khẩu và chép thêm một bản sang ổ khác.

- **Tự lưu hằng ngày (từ v3.3)**: bật công tắc, chọn giờ (ví dụ 17:00). Tới giờ, app **đang mở** trên máy đó hiện hộp lưu dữ liệu ở bất kỳ màn hình nào, phiếu đang nhập dở không mất. Nếu trình duyệt đã được phép ghi thư mục (chọn "Cho phép trong mỗi lần truy cập" khi Chrome hỏi) thì tự chạy luôn, chưa thì bấm **Lưu ngay**. Có nút Để sau 15 phút, Bỏ qua hôm nay. Máy tắt lúc tới giờ thì lần mở app sau nhắc bù. Cài đặt riêng cho từng tài khoản trên từng máy.

## 4g. Xóa dữ liệu dự án, xóa tài khoản (từ v3.3, chỉ Quản trị)

- **Hệ thống → Dữ liệu → Xóa dữ liệu**: chọn dự án → chọn mức → **gõ đúng mã dự án** → F8. Xóa cả phiếu đã ghi sổ và tháng đã khóa sổ, **không khôi phục được**. Màn hình báo bản lưu về PC gần nhất và số thay đổi sau đó, chỉ để nhắc, không chặn.
  - **Mức 1 – Xóa số liệu, giữ khung**: xóa phiếu kho, PO, quỹ, bàn giao, thẻ TS CCDC, tiến độ, khóa sổ, Nhật ký, ảnh; giữ dự án, vị trí, hạng mục, người được làm việc. Số phiếu đánh lại từ 001. Hợp khi nhập thử xong muốn làm lại.
  - **Mức 2 – Xóa cả dự án**: xóa thêm vị trí, hạng mục, kho dự án và chính dự án.
  - Luôn giữ: danh mục dùng chung, tài khoản, thẻ đã chuyển sang dự án khác (kèm ảnh), một dòng Nhật ký ghi ai xóa, lúc nào, bao nhiêu phiếu.
  - Số liệu xóa trọn gói (lỗi thì giữ nguyên tất cả), ảnh dọn sau. Đứt mạng khi dọn ảnh: mức 1 bấm xóa lại, mức 2 bấm **Dọn ảnh** ở thanh vàng.
- **Hệ thống → Người dùng → F8**: xóa tài khoản đang chọn. Mất đăng nhập và mọi quyền; tên vẫn còn trên phiếu cũ, Nhật ký. Tạo lại được tài khoản mới cùng email. Không tự xóa được tài khoản của mình. Chỉ tạm nghỉ thì tắt **Hoạt động**.

## 5. Kiểm tra quy tắc không cần Supabase

```powershell
cd D:\App_quanly_duan\supabase\test
npm install
npm test
```

Chạy toàn bộ quy tắc ghi sổ trên một PostgreSQL nhúng và in kết quả từng kiểm tra.

## 6. Chưa có trong MVP (giai đoạn sau)

Kiểm kê kho / CCDC / quỹ trên điện thoại, cài app lên màn hình điện thoại (PWA), mẫu in PO theo mẫu riêng của công ty.

## 7. Bản chạy thật

- Địa chỉ: https://btc.thiensongroup.org (Cloudflare Pages, dự án `btc-thienson`, địa chỉ gốc https://btc-thienson.pages.dev; tên miền trỏ bằng bản ghi CNAME `btc` → `btc-thienson.pages.dev` ở PA Việt Nam, trang quản lý https://access.pavietnam.vn → DNS). Chuyển từ Netlify sang ngày 08/12/2026 vì Netlify gói Free chỉ cho khoảng 20 lần deploy/tháng.
- Dữ liệu: Supabase dự án `ban-thi-cong` (Singapore), tổ chức App_QTHT.
- Thứ tự cập nhật: (1) chạy migration mới trên Supabase (nếu có) → (2) triển khai lại Edge Function (nếu có sửa) → (3) đưa web lên.
- Cập nhật bản mới: `cd web`, `npm run build`, rồi vào Cloudflare → Workers & Pages → btc-thienson → **Create deployment**, tải thư mục `web/dist` (hoặc file zip của nó) lên → **Deploy**.
- Hạn mức Cloudflare Pages gói Free: 500 lần deploy/tháng, truy cập và băng thông không giới hạn. Vẫn nên xem thử trên máy trước: `npm run build`, `npm run preview`, mở http://localhost:4173.
- **Không dùng Netlify để dự phòng.** Site `btc-thienson` trên Netlify còn chạy bản v2.2, không hợp với cơ sở dữ liệu đã chạy migration 009–017 (phân quyền, đánh số, bỏ duyệt, Sổ tài sản). Không trỏ CNAME `btc` về `btc-thienson.netlify.app`. Cloudflare trục trặc thì báo người phụ trách, không chuyển sang bản cũ.

## 8. Phiên bản

Code gốc: GitHub `vuchu1190/App_quanly_duan`, nhánh `main`. Lấy bản mới nhất về máy: `cd D:\App_quanly_duan` rồi `git pull`.

Quy ước: mỗi lần đưa bản mới lên chạy thật là một phiên bản, đánh số tăng dần **v2.0 → v2.1 → v2.2…** (đổi lớn thì lên v3.0). Mỗi phiên bản được lưu trong git (commit + nhãn `v2.x`), nên luôn xem lại hoặc quay về được bản cũ:

```powershell
cd D:\App_quanly_duan
git tag                 # danh sách phiên bản
git checkout v2.4       # mở lại đúng code của v2.4 (quay về bản mới nhất: git checkout main)
```

Bản v2.0–v2.2 có lịch sử git riêng (trước khi đưa code lên GitHub): nhãn `v2.0`, `v2.1`, `v2.2` và nhánh `ban-cu-v2.2` chỉ có trên máy D:\App_quanly_duan. Bản v2.3 không có nhãn riêng (gộp vào commit đầu trên GitHub).

| Phiên bản | Ngày | Nội dung chính |
|---|---|---|
| v2.0 | 04/12/2026 | Toàn bộ MVP + giai đoạn 2 (tiến độ, bản vẽ — bản vẽ đã bỏ ở v2.2). Thêm: Quản trị tạo tài khoản, đặt lại mật khẩu, bắt đổi mật khẩu lần đầu, nút Đổi mật khẩu, link Quên mật khẩu; tắt tự đăng ký (migration 005, Edge Function `admin-users`) |
| v2.1 | 07/12/2026 | Vị trí nhiều cấp (Tháp → Tầng → Căn → Phòng, tùy biến từng nhánh), nhân bản tầng, tên các cấp; chọn hạng mục bằng một ô có đường dẫn; PO thêm hàng loạt theo hạng mục; báo cáo lọc theo nhánh vị trí, hạng mục xuyên tầng, "Xem đến cấp"; mọi báo cáo và danh sách sắp xếp được và kéo đổi độ rộng cột (migration 007) |
| v2.2 | 07/12/2026 | Bỏ "Bản đồ tiến độ" và "Thiết lập bản vẽ"; thẻ "% thi công" ở Tổng quan mở báo cáo Tiến độ thi công (migration 008 xóa bảng bản vẽ) |
| v2.3 | 13/12/2026 | Logo Thiên Sơn Stone Group, tên app "Quản lý Dự án", số phiên bản ở góc menu (lấy từ `web/package.json`); phím tắt F1–F10, Enter chuyển ô; nút Ghi sổ / Nháp ở form phiếu kho; PO không bắt buộc (nhóm "Ngoài PO"), cho phép tồn âm có cảnh báo, xóa được phiếu kho đã ghi sổ, tháng khóa sổ không xóa được phiếu (migration 009); phân quyền dạng tích thay vai trò, bỏ bước duyệt (migration 010, 012); đánh số phiếu kho theo tháng `12.26-NK-001`, cấp số khi ghi sổ, đánh lại số (migration 011); phím tắt cả ở CCDC, Quỹ, Dự án – vị trí |
| v2.4 | 14/12/2026 | Menu **Tài sản & CCDC** gồm Sổ tài sản & CCDC + Phiếu bàn giao TS, CCDC; danh mục đổi tên **Danh mục vật tư** (bỏ tab CCDC, Tài sản); thẻ tạo trực tiếp ở Sổ, đủ thông tin theo kế toán, giá trị còn lại tự tính theo thời gian phân bổ; phiếu bàn giao bắt buộc người nhận + ngày giờ, giao một phần lô CCDC; nhập thẻ từ Excel; thẻ CCDC / tài sản cũ và mã danh mục chưa có thẻ tự chuyển sang Sổ (migration 013) |
| v2.5 | 14/12/2026 | Xóa, lọc đủ ở Cấp vật tư (PO), Danh mục vật tư, Dự án – vị trí – hạng mục, Danh mục khác: chưa phát sinh thì xóa (tích chọn + F8), đã phát sinh thì không; xóa dự án (người có tích Xóa); PO xóa được mọi trạng thái nếu chưa có phiếu kho; tích Xóa cho Danh mục và Dự án, vị trí, hạng mục; bỏ công tắc Đang dùng (trừ dự án); PO lọc theo số / căn cứ / khoảng ngày; Danh mục khác có ô tìm; F1 xem mã vật tư (migration 014) |
| v3.0 | 14/12/2026 | Gộp v2.6 – v2.8. **Chế độ Xem / Sửa** cho mọi phiếu (kho, quỹ, bàn giao TS/CCDC), thẻ tài sản, PO, Danh mục vật tư, Dự án – vị trí – hạng mục, Danh mục khác: F2 sửa thẳng cả phiếu đã ghi sổ, F3 ghi theo nút chọn Ghi sổ / Nháp rồi về Xem, **Esc** thoát (đang sửa có thay đổi thì hỏi); bỏ nút Bỏ ghi sổ, Hủy phiếu; quỹ được phép âm (cảnh báo); không đổi ngày phiếu sang năm khác (migration 015). **Năm tài chính**: ô chọn năm, tạo / xóa năm, chuyển năm (tạo năm sau + khóa sổ năm cũ), số dư tự chuyển; **Số dư đầu kỳ** (tồn kho, quỹ, tài sản) cho người có Sửa ở Hệ thống; phiếu quỹ loại Số dư đầu kỳ (migration 016). Phím F1–F8 ở mọi menu: báo cáo, Nhật ký, Tiến độ, Người dùng Bổ sung 16/12/2026: mẫu Excel PO / phiếu kho / phiếu thu chi đổi cột "Mã phân khu" thành "Mã vị trí" (đủ 8 cấp), thêm sheet tra mã vị trí – hạng mục, dòng ví dụ PO lấy mã thật của dự án |
| v3.0.1 | 18/12/2026 | F2 ở danh sách (phiếu kho, quỹ, bàn giao, PO, Sổ tài sản, Số dư đầu kỳ) mở thẳng phiếu ở chế độ Sửa, không phải bấm F2 lần nữa; sửa lỗi mở phiếu Quỹ tiền mặt bị trắng trang |
| v3.1 | 18/12/2026 | Quỹ tiền mặt và Phiếu bàn giao TS, CCDC: tích chọn mọi phiếu, **F8 xóa nhiều** cả phiếu Đã ghi sổ (cần tích Xóa; quỹ: báo tồn quỹ trước / sau; bàn giao: thẻ trả về như trước phiếu, gộp thẻ con), **F2 Sửa (n)** hàng loạt (quỹ: Ngày, Người nộp / nhận, Lý do, Danh mục chi phí; bàn giao: Người nhận, Ngày giờ bàn giao, Diễn giải) (migration 017) |
| v3.2 | 25/12/2026 | **Sao lưu về PC** (mục 4f): mọi tài khoản sao lưu dự án mình làm việc theo quyền Xem; bản đọc `Mo_ho_so.html` không cần mạng + Excel + ảnh, chỉ tải ảnh mới, đối chiếu với web; Quản trị được nhắc hằng ngày ở Tổng quan; Nhật ký ghi thêm dự án của từng dòng (migration 018) |
| v3.3 | 25/12/2026 | Menu **Hệ thống → Dữ liệu**: Lưu dữ liệu về PC có **hẹn giờ hằng ngày**; **Xóa dữ liệu** dự án 2 mức, kể cả tháng khóa sổ, chốt bằng gõ mã dự án, dọn luôn ảnh và Nhật ký (mục 4g). **Xóa tài khoản** người dùng (F8). Xóa dự án chỉ còn Quản trị; sửa lỗi không xóa được dự án có tầng trùng mã ở hai tháp (migration 019) |
| v3.4 | 30/12/2026 | Sửa lỗi sau đợt test toàn app. **Ô số kiểu Việt Nam** (12,5 / 1.200) ở mọi màn hình; **chống bấm trùng** khi Ghi; cảnh báo tồn âm cộng mọi dòng, trả lại vượt số đã nhận, trùng số phiếu Tổng kho; **% cấp và Còn thiếu** không bù trừ giữa các dòng; Tổng quan có **Phiếu Nháp chưa ghi sổ**; danh sách phiếu kho thêm cột Vật tư, Diễn giải, tổng chỉ cộng phiếu đã ghi sổ; Sổ quỹ xếp thu trước chi; bản in đúng tên công ty; **điện thoại: mỗi dòng vật tư là một thẻ**, nút Ghi ở cuối. Cơ sở dữ liệu: PO tự tính lại trạng thái, % theo KL thiết kế mới, chặn lẫn dự án, chặn ghi đè khi hai người cùng sửa, khóa sổ gồm tiến độ (migration 020) |
| v3.5 | 30/12/2026 | **Nhập liệu nhanh** (mục 4d2): Nhân bản phiếu / PO; Trả lại từ phiếu xuất; mục vừa dùng nằm đầu danh sách; giữ phiếu đang nhập dở; cảnh báo phiếu giống hệt; **tạo danh mục ngay trong phiếu**. Kho thêm tay là kho cấp hàng. Chỉ sửa web, không có migration mới |
| v3.5.1 | 30/12/2026 | Sau khi test v3.5 trên web thật: **cảnh báo phiếu thu chi trùng**; ô chọn hạng mục mở nhanh với dự án vài nghìn hạng mục; tạo danh mục trong phiếu không nạp lại toàn bộ danh mục. Chỉ sửa web, không có migration mới |
| v3.6 | 30/12/2026 | **Chắc và nhẹ hơn.** Đổi dự án nhanh không còn lẫn số liệu dự án khác; **PO ghi trọn gói** (không ra PO thiếu dòng, không ra 2 PO khi mạng yếu); hỏi trước khi rời phiếu đang sửa bằng menu, Back, đổi dự án; mất mạng báo rõ + nút Thử lại; **tìm không dấu** ở mọi ô; gõ thẳng địa chỉ không có quyền thì báo rõ; mở app tải ít hơn, không nạp lại mỗi lần đổi tab; ngày ở Tiến độ cấp hàng đúng cả trước 7 giờ sáng. **Phải chạy migration 021 trước khi đưa web lên** |
| v3.6.1 | 31/12/2026 | Dọn code thừa của bước duyệt cũ (đã bỏ từ v2.3): bỏ ô **Hạn mức phiếu chi** ở Dự án (không còn tác dụng; cột `cash_limit` vẫn giữ trong cơ sở dữ liệu) và các câu "cần Chỉ huy trưởng duyệt". Chỉ sửa web, không có migration mới |
| v4.0 | 31/12/2026 | **Giao diện mới**: một bộ màu (xanh Thiên Sơn là chính; đỏ chỉ khi trễ, xóa, lỗi; cam khi vượt), một kiểu chữ IBM Plex Sans, khoảng trắng rộng hơn; menu chia 3 nhóm; Tổng quan có 2 số chính và "Việc cần xử lý"; ẩn nút không dùng được; hai nút Lưu nháp / Ghi sổ; danh sách dạng thẻ và nút Ghi ở đáy trên điện thoại. Cách tính, dữ liệu, mẫu in không đổi. Chỉ sửa web, không có migration mới |
| v4.0.1 | 31/12/2026 | Màn hình rộng (trên 1.900 điểm): nội dung trải hết chiều ngang, nút thẳng hàng với khung; Tổng quan đưa "Việc cần xử lý" sang cột phải |
