/**
 * The "Telegram" trong Cai dat: lien ket tai khoan voi bot Telegram de ghi giao dich bang tin nhan / anh hoa don
 * va nhan thong bao. Lien ket bang deep link: bam "Ket noi" -> mo Telegram -> bam Start; trang tu hoi trang thai
 * moi 3 giay (toi da 10 phut, bang thoi han ma lien ket) de biet da lien ket xong.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Send, Link2Off, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { telegramService, type TelegramStatus } from "@/services/telegramService";
import { openExternal } from "@/lib/native";
import { toastError } from "@/lib/notify";

// Hoi trang thai lien ket moi 3 giay, toi da 10 phut
const POLL_MS = 3000;
const POLL_FOR_MS = 10 * 60 * 1000;

/** Bot Telegram: ghi nhanh bang tin nhan / anh hoa don + nhan thong bao */
export function TelegramCard() {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  // Bo dem hoi trang thai dang chay (de dung khi xong / go component)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  };

  const load = useCallback(async () => {
    try {
      const s = await telegramService.status();
      setStatus(s);
      return s;
    } catch (err) {
      toastError(err);
      return null;
    }
  }, []);

  useEffect(() => {
    load();
    // Roi trang -> dung hoi trang thai
    return stopPolling;
  }, [load]);

  // Tao deep link (chua ma lien ket 1 lan) va mo Telegram
  const connect = async () => {
    setBusy(true);
    try {
      const { deepLink: url } = await telegramService.link();
      setDeepLink(url);
      openExternal(url);
      // cho nguoi dung bam Start ben Telegram roi tu cap nhat trang thai
      stopPolling();
      const startedAt = Date.now();
      pollRef.current = setInterval(async () => {
        const s = await telegramService.status().catch(() => null);
        if (s?.linked) {
          setStatus(s);
          setDeepLink(null);
          stopPolling();
          toast.success("Đã kết nối Telegram");
        } else if (Date.now() - startedAt > POLL_FOR_MS) stopPolling();
      }, POLL_MS);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // Bat / tat gui thong bao qua Telegram
  const toggleNotify = async () => {
    if (!status) return;
    try {
      setStatus(await telegramService.update({ notify: !status.notify }));
    } catch (err) {
      toastError(err);
    }
  };

  // Ngat ket noi: bot khong ghi giao dich / gui thong bao cho chat nay nua
  const unlink = async () => {
    setBusy(true);
    try {
      setStatus(await telegramService.unlink());
      setConfirmUnlink(false);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Send className="size-5" />
          Telegram
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Nhắn “cafe 45k” hoặc gửi ảnh hoá đơn cho bot để ghi nhanh (có nút xác nhận); xem số dư, chi tiêu hôm nay, tạo mã VietQR; nhận thông báo ngay trong Telegram.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {!status ? (
          <p className="text-sm text-muted-foreground">Đang tải…</p>
        ) : !status.enabled ? (
          <p className="text-sm text-muted-foreground">Máy chủ chưa bật bot Telegram (quản trị viên cần đặt TELEGRAM_BOT_TOKEN).</p>
        ) : status.linked ? (
          <>
            <p className="text-sm">
              Đã kết nối{status.username ? <> với <b>@{status.username}</b></> : status.firstName ? <> với <b>{status.firstName}</b></> : null}.
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" checked={status.notify} onChange={toggleNotify} />
              Gửi thông báo qua Telegram
            </label>
            <div className="flex flex-wrap gap-2">
              {status.botUsername && (
                <Button variant="outline" size="sm" onClick={() => openExternal(`https://t.me/${status.botUsername}`)}>
                  <ExternalLink className="size-4" /> Mở bot
                </Button>
              )}
              <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmUnlink(true)}>
                <Link2Off className="size-4" /> Ngắt kết nối
              </Button>
            </div>
          </>
        ) : (
          <>
            <Button onClick={connect} loading={busy}>
              <Send className="size-4" /> Kết nối Telegram
            </Button>
            {deepLink && (
              <p className="text-sm text-muted-foreground" role="status">
                Telegram đã mở — bấm <b>Start</b> để hoàn tất (mã có hiệu lực 10 phút). Chưa mở?{" "}
                <a href={deepLink} target="_blank" rel="noreferrer" className="text-primary underline">
                  Mở liên kết
                </a>
              </p>
            )}
          </>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmUnlink}
        onOpenChange={setConfirmUnlink}
        title="Ngắt kết nối Telegram?"
        description="Bot sẽ không ghi giao dịch hay gửi thông báo cho chat này nữa."
        loading={busy}
        onConfirm={unlink}
      />
    </Card>
  );
}
