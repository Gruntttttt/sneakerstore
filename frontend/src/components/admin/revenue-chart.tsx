"use client";

import { useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { formatVND } from "@/lib/utils";

interface Point {
  label: string;
  revenue: number;
  orders: number;
}

export function RevenueChart({
  daily,
  weekly,
  monthly,
}: {
  daily: Point[];
  weekly: Point[];
  monthly: Point[];
}) {
  const [range, setRange] = useState<"daily" | "weekly" | "monthly">("daily");
  const data = range === "daily" ? daily : range === "weekly" ? weekly : monthly;

  return (
    <div className="rounded-3xl border border-zinc-200 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h2 className="text-lg font-extrabold text-zinc-950">Biểu đồ doanh thu hợp lệ</h2>
          <p className="text-xs text-zinc-500">
            Chỉ tính các đơn đã thanh toán (PAID) hoặc đã giao hàng thành công (DELIVERED).
          </p>
        </div>
        <div className="inline-flex rounded-xl bg-zinc-100 p-1 text-xs font-semibold">
          {(
            [
              ["daily", "7 ngày"],
              ["weekly", "4 tuần"],
              ["monthly", "6 tháng"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setRange(key)}
              className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${
                range === key ? "bg-white text-zinc-950 shadow-xs" : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
            <defs>
              <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#ea580c" stopOpacity={0.28} />
                <stop offset="95%" stopColor="#ea580c" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
            <XAxis dataKey="label" tick={{ fontSize: 12, fill: "#71717a" }} />
            <YAxis
              tick={{ fontSize: 11, fill: "#71717a" }}
              tickFormatter={(v) => `${Math.round(v / 1_000_000)}tr`}
            />
            <Tooltip
              formatter={(value) => [formatVND(Number(value ?? 0)), "Doanh thu"]}
              contentStyle={{ borderRadius: 12, borderColor: "#e4e4e7", fontSize: 12 }}
            />
            <Area
              type="monotone"
              dataKey="revenue"
              stroke="#ea580c"
              strokeWidth={2.5}
              fill="url(#revGrad)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
