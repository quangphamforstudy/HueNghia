-- VNPAY-QR (MMS): cổng thứ hai, chọn bằng biến môi trường ONLINE_PAYMENT_PROVIDER=VNPAY_QR (mặc định vẫn là VNPAY).
-- Bảng chỉ lưu TÊN nhóm khóa ở secret_ref; khóa nằm trong biến môi trường VNPAYQR_SANDBOX_* / VNPAYQR_PRODUCTION_*: APP_ID, CREATE_SECRET, CHECK_SECRET, REFUND_SECRET, NOTIFY_SECRET, NOTIFY_IPS (tùy chọn).
-- Dòng sandbox dùng thông tin test VNPAY cấp (mã merchant / terminal không phải bí mật). Dòng production TẮT, điền mã thật khi VNPAY cấp.
INSERT INTO payment_providers (code, name, environment, is_active, adapter_key, api_base_url, merchant_code, signature_algorithm, secret_ref, sort_order, config) VALUES
  ('VNPAY_QR', 'VNPAY QR', 'sandbox', TRUE, 'vnpay-qr', 'https://doitac-tran.vnpaytest.vn', '1600609444', 'MD5', 'VNPAYQR_SANDBOX', 3,
   '{"merchant_name":"HUE NGHIA","merchant_type":"4789","terminal_id":"HNGTE111","master_mer_code":"A000000775","create_path":"/QRCreateAPIRestV2/rest/CreateQrcodeApi/createQrcode","check_path":"/CheckTransaction/rest/api/CheckTrans","refund_path":"/mms/refund"}'),
  ('VNPAY_QR', 'VNPAY QR', 'production', FALSE, 'vnpay-qr', 'https://CHUA-CO-URL-PRODUCTION.invalid', NULL, 'MD5', 'VNPAYQR_PRODUCTION', 4,
   '{"merchant_name":"HUE NGHIA","merchant_type":"4789","terminal_id":"","master_mer_code":"A000000775","create_path":"/QRCreateAPIRestV2/rest/CreateQrcodeApi/createQrcode","check_path":"/CheckTransaction/rest/api/CheckTrans","refund_path":"/mms/refund"}')
ON CONFLICT (code, environment) DO NOTHING;
