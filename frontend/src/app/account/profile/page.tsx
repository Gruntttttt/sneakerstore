"use client";

import { useState } from "react";
import { useStore } from "@/store/use-store";
import { Button, Input } from "@/components/ui/primitives";
import { toast } from "sonner";
import { requestJson, requestMessage } from "@/lib/client-request";

export default function AccountProfilePage() {
  const { user, refreshAuth } = useStore();
  const [nameInput, setNameInput] = useState<string | null>(null);
  const [phoneInput, setPhoneInput] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const name = nameInput ?? user?.name ?? "";
  const phone = phoneInput ?? user?.phone ?? "";

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPwd, setSavingPwd] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    setSavingProfile(true);
    try {
      await requestJson("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone }),
      });
      await refreshAuth();
      toast.success("Đã cập nhật thông tin cá nhân");
    } catch (error) {
      toast.error(requestMessage(error));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPwd) return;
    setSavingPwd(true);
    try {
      await requestJson("/api/account/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      toast.success("Đổi mật khẩu thành công");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (error) {
      toast.error(requestMessage(error));
    } finally {
      setSavingPwd(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-zinc-200 bg-white p-6">
        <h1 className="text-xl font-black text-zinc-950">Thông tin cá nhân</h1>
        <form onSubmit={handleSaveProfile} className="mt-5 max-w-lg space-y-4">
          <div>
            <label htmlFor="profile-email" className="text-xs font-bold uppercase text-zinc-500">Email</label>
            <Input id="profile-email" value={user?.email || ""} disabled className="mt-1" />
          </div>
          <div>
            <label htmlFor="profile-name" className="text-xs font-bold uppercase text-zinc-500">Họ và tên</label>
            <Input id="profile-name" value={name} onChange={(e) => setNameInput(e.target.value)} required className="mt-1" />
          </div>
          <div>
            <label htmlFor="profile-phone" className="text-xs font-bold uppercase text-zinc-500">Số điện thoại</label>
            <Input id="profile-phone" value={phone} onChange={(e) => setPhoneInput(e.target.value)} placeholder="0901234567" className="mt-1" />
          </div>
          <Button type="submit" variant="primary" disabled={savingProfile}>
            {savingProfile ? "Đang lưu..." : "Lưu thay đổi"}
          </Button>
        </form>
      </div>

      <div className="rounded-3xl border border-zinc-200 bg-white p-6">
        <h2 className="text-xl font-black text-zinc-950">Đổi mật khẩu</h2>
        <form onSubmit={handleChangePassword} className="mt-5 max-w-lg space-y-4">
          <div>
            <label htmlFor="profile-current-password" className="text-xs font-bold uppercase text-zinc-500">Mật khẩu hiện tại</label>
            <Input id="profile-current-password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              className="mt-1"
            />
          </div>
          <div>
            <label htmlFor="profile-new-password" className="text-xs font-bold uppercase text-zinc-500">Mật khẩu mới</label>
            <Input id="profile-new-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              placeholder="Tối thiểu 8 ký tự, gồm chữ hoa, thường, số"
              className="mt-1"
            />
          </div>
          <div>
            <label htmlFor="profile-confirm-password" className="text-xs font-bold uppercase text-zinc-500">Xác nhận mật khẩu mới</label>
            <Input id="profile-confirm-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              className="mt-1"
            />
          </div>
          <Button type="submit" variant="secondary" disabled={savingPwd}>
            {savingPwd ? "Đang cập nhật..." : "Đổi mật khẩu"}
          </Button>
        </form>
      </div>
    </div>
  );
}
