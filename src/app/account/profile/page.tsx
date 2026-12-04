"use client";

import { useState } from "react";
import { useStore } from "@/store/use-store";
import { Button, Input } from "@/components/ui/primitives";
import { toast } from "sonner";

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
    setSavingProfile(true);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Không thể cập nhật thông tin");
        return;
      }
      await refreshAuth();
      toast.success("Đã cập nhật thông tin cá nhân");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPwd(true);
    try {
      const res = await fetch("/api/account/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Không thể đổi mật khẩu");
        return;
      }
      toast.success("Đổi mật khẩu thành công");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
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
            <label className="text-xs font-bold uppercase text-zinc-500">Email</label>
            <Input value={user?.email || ""} disabled className="mt-1" />
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">Họ và tên</label>
            <Input value={name} onChange={(e) => setNameInput(e.target.value)} required className="mt-1" />
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">Số điện thoại</label>
            <Input value={phone} onChange={(e) => setPhoneInput(e.target.value)} placeholder="0901234567" className="mt-1" />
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
            <label className="text-xs font-bold uppercase text-zinc-500">Mật khẩu hiện tại</label>
            <Input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              className="mt-1"
            />
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">Mật khẩu mới</label>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              placeholder="Tối thiểu 8 ký tự, gồm chữ hoa, thường, số"
              className="mt-1"
            />
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">Xác nhận mật khẩu mới</label>
            <Input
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
