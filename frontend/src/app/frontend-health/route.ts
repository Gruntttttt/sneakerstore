import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      service: "sneakerstore-frontend",
      version: process.env.APP_VERSION || "dev",
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
