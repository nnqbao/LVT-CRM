---
id: bt-lop-ban-tru
title: Bán trú: lớp bán trú, báo cơm, điểm danh, thực đơn
menu: Bán trú
roles: Quản lý bán trú, Nghiệp vụ bán trú (bảo mẫu)
keywords: ban tru, lop ban tru, bao com, huy suat, diem danh ban tru, thuc don, an chay, phat giao, cong giao, di ung, bep, xuat excel, bao mau
---
Quản lý học sinh ăn và ngủ trưa bán trú: lớp bán trú, chế độ ăn, **lưu ý dị ứng**, báo cơm, điểm danh cuối buổi và tổng hợp cho bếp.

@video(bt-lop-ban-tru)

| Quyền (dòng **Bán trú** trong nhóm quyền) | Làm được |
|---|---|
| **Quản lý bán trú** (và Văn thư, Administrator) | Mọi lớp bán trú: tạo lớp, thêm học sinh, chọn bảo mẫu, phòng ngủ, **chốt ăn / không ăn (báo cơm)**, thực đơn, lịch ngày chay |
| **Nghiệp vụ bán trú** | Chỉ lớp được phân công: phần ăn, điểm danh cuối buổi; xem báo cơm và thực đơn |

#### Lớp bán trú (Quản lý)
Tab **Lớp bán trú** [[1]]: **Nhập Excel** [[2]] đúng file danh sách của trường (mỗi sheet một lớp; có bước xem trước, chỉ thêm học sinh đã có trong hệ thống) hoặc **+ Tạo lớp bán trú** [[3]]. Bấm một lớp [[4]] để mở, **Sửa** [[5]] để đổi bảo mẫu, phòng ngủ.

Mỗi lớp bán trú có một **bảo mẫu phụ trách** và mỗi bảo mẫu chỉ phụ trách một lớp; **tên lớp tự đặt theo giới tính và tên bảo mẫu** (Cô Cần, Thầy Phong; trùng tên thì thêm tên đệm). Giới tính chọn ở **Thiết lập người dùng**. Lớp toàn **NAM** hoặc toàn **NỮ** (nhãn màu ở đầu thẻ, có nút lọc), gồm học sinh từ nhiều lớp chính, và có **phòng ngủ** cố định cả năm học. **Bảo mẫu nam chỉ giữ lớp NAM**; bảo mẫu nữ giữ được lớp NAM hoặc NỮ. Nhiều lớp ngủ chung một phòng lớn (Hội trường…) là bình thường: ghi cùng tên phòng, thẻ lớp hiện **Chung phòng với…**. Chưa thấy tên thầy cô trong danh sách: thêm ở **Kỳ bán trú → Giáo viên tham gia**.

Menu Lớp học đã ẩn nên danh sách học sinh nằm ở Bán trú: khi **Nhập Excel**, học sinh chưa có sẽ được **tạo mới** kèm lớp chính của năm học (đầu năm học mới nhập lại file của năm đó). Muốn thêm một em, mở lớp → **+ Thêm học sinh** → **Học sinh mới**.

![Lớp bán trú: 1 tab, 2 Nhập Excel, 3 Tạo lớp, 4 một lớp, 5 Sửa](bt-lop-ban-tru)

#### Phần ăn và lưu ý dị ứng
Trong lớp, khung đỏ **LƯU Ý DỊ ỨNG** [[1]] luôn ở trên cùng; bấm vào khung (mũi tên ›) để xổ ra hoặc thu gọn danh sách, số em có dị ứng luôn hiện ngay cả khi thu gọn. Chọn việc cần làm [[2]]; bấm **Phần ăn** [[3]] ở từng em để chọn chế độ ăn (không chay, chay cả năm, **chay Phật giáo 1-15**: ăn chay mùng 1 và rằm âm lịch, **chay Phật giáo 14-30**: ngày 14 và 30 âm lịch — tháng âm chỉ 29 ngày thì chỉ ngày 14, chay Công giáo), ghi **lưu ý dị ứng**, thêm ngày ăn chay hoặc ăn mặn riêng.

![Lớp bán trú: 1 lưu ý dị ứng, 2 chọn việc, 3 Phần ăn](bt-phan-an)

::: warn
Lưu ý dị ứng hiện màu đỏ ở mọi màn hình và đứng đầu file Excel cho bếp. Ghi đủ, ghi rõ món em đó không được ăn.
:::

#### Báo cơm (Quản lý bán trú chốt)
Chọn **Báo cơm**: số em ăn hiện ở [[1]]; em nào không ăn thì Quản lý bán trú bấm **Ăn** để đổi thành **Nghỉ** [[2]], suất ăn tự trừ. Chỉ **Quản lý bán trú** chốt ăn / không ăn; Nghiệp vụ bán trú xem được danh sách.

![Báo cơm: 1 số em ăn, 2 nút Ăn / Nghỉ](bt-bao-com)

#### Điểm danh cuối buổi (11:30 – 12:00)
Chọn **Điểm danh cuối buổi**, bấm vào em vắng [[1]] rồi **Lưu điểm danh** [[2]].

![Điểm danh cuối buổi trên điện thoại: 1 em vắng, 2 Lưu điểm danh](bt-diem-danh-mobile)

#### Ngày nghỉ bán trú (Quản lý)
Tab **Thực đơn** → **Đánh dấu ngày nghỉ**: chọn từ ngày, đến ngày và lý do (nghỉ thi, nghỉ lễ…). Ngày nghỉ có suất ăn bằng 0 và không cần điểm danh. Bỏ đánh dấu cũng ở nút này. **Nhập thực đơn cả tháng:** Thực đơn → **Tháng** → **Import Excel**, chọn thẳng file nhà cung cấp gửi hằng tháng; dòng NGHỈ… và ngày thứ 2 đến thứ 6 không có thực đơn tự thành ngày nghỉ (xem danh sách trước khi Lưu, bỏ chọn nếu không đúng). File không có món chay nên món chay nhập thêm bằng nút **Sửa** từng ngày. Thứ 7, Chủ nhật tự tính là nghỉ nếu không có thực đơn.

#### Báo cơm & bếp
Tab **Báo cơm & bếp**: tổng suất theo từng loại thực đơn [[1]], **Xuất Excel ngày** [[2]] cho bếp, danh sách dị ứng [[3]] và bảng theo phòng: sĩ số, báo nghỉ, suất ăn, vắng cuối buổi [[4]]. Trong file Excel, cột Lớp bán trú ghi **họ tên bảo mẫu**.

Chọn **Tháng** rồi bấm **Xuất Excel tháng**: mỗi học sinh một dòng, ghi rõ **số buổi vắng cuối buổi**, số buổi báo nghỉ (không ăn) và những ngày đó; sheet thứ hai tổng hợp theo lớp.

![Báo cơm & bếp: 1 tổng suất, 2 Xuất Excel, 3 dị ứng, 4 theo phòng](bt-bep)

#### Thực đơn và lịch ngày chay (Quản lý)
Tab **Thực đơn**: mỗi ngày ba thực đơn (bình thường, chay Phật giáo, chay Công giáo được ăn cá) và tráng miệng; **Chép từ tuần trước** [[1]], **Nhập thực đơn** / **Sửa** từng ngày [[2]].

Bấm **Tháng** để xem thực đơn cả tháng và **Xuất Excel**. Quản lý bán trú có thể nhập cả tháng bằng Excel: bấm **Tải file mẫu** (mỗi dòng một ngày: Ngày dd/mm/yyyy, Bình thường, Chay Phật giáo, Chay Công giáo, Tráng miệng), điền rồi bấm **Import Excel**, xem trước và **Lưu**. Ngày có trong file thay thực đơn đã nhập của ngày đó; ngày không có giữ nguyên.

![Thực đơn tuần: 1 Chép từ tuần trước, 2 nhập một ngày](bt-thuc-don)

Tab **Lịch ngày chay**: chỉ còn lịch **Công giáo** — dùng nút chọn nhanh (mọi thứ Sáu; Mùa Chay), bấm từng ngày để thêm hoặc bỏ, rồi **Lưu lịch**. Chay Phật giáo tự tính theo âm lịch, không cần chọn ngày.

![Lịch ngày chay: 1 tôn giáo, 2 chọn nhanh](bt-lich-chay)

### Câu hỏi thường gặp
??? Học sinh nghỉ học thì sao?
Khi lớp chủ nhiệm ghi nghỉ học, em đó tự rời lớp bán trú từ ngày nghỉ; Quản lý và người phụ trách lớp nhận thông báo.

??? Không bấm được Ăn / Nghỉ?
Chỉ Quản lý bán trú chốt ăn / không ăn. Báo Quản lý bán trú em nào không ăn.
