import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { verifyUnsubscribeToken } from "@/lib/email/unsubscribe-token"

function escapeHtml(s: string): string {
  return s.split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
}

function page(title: string, body: string): NextResponse {
  const html = "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><title>" + title + "</title></head><body style='font-family: sans-serif; max-width: 480px; margin: 48px auto; padding: 0 16px; color: #0f172a;'>" + body + "</body></html>"
  return new NextResponse(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
}

function param(req: NextRequest, key: string): string {
  return req.nextUrl.searchParams.get(key) || ""
}

export async function GET(req: NextRequest) {
  const c = param(req, "c")
  const e = param(req, "e")
  const t = param(req, "t")
  if (!verifyUnsubscribeToken(c, e, t)) {
    return new NextResponse("Invalid or expired unsubscribe link.", { status: 400 })
  }
  const action = "/api/unsubscribe?c=" + encodeURIComponent(c) + "&e=" + encodeURIComponent(e) + "&t=" + encodeURIComponent(t)
  const body = "<h1 style='font-size: 20px;'>Unsubscribe</h1><p>Unsubscribe <strong>" + escapeHtml(e) + "</strong> from future broadcast emails?</p><form method='post' action='" + action + "'><button type='submit' style='padding: 10px 16px; border: 0; border-radius: 6px; background: #0f172a; color: #fff; font-size: 14px;'>Unsubscribe</button></form>"
  return page("Unsubscribe", body)
}


export async function POST(req: NextRequest) {
  const c = param(req, "c")
  const e = param(req, "e")
  const t = param(req, "t")
  if (!verifyUnsubscribeToken(c, e, t)) {
    return new NextResponse("Invalid or expired unsubscribe link.", { status: 400 })
  }
  const email = e.trim().toLowerCase()
  await prisma.emailOptOut.upsert({
    where: { email },
    create: { email, reason: "Unsubscribed" },
    update: {},
  })
  const body = "<h1 style='font-size: 20px;'>Unsubscribed</h1><p>" + escapeHtml(email) + " will no longer receive broadcast emails.</p>"
  return page("Unsubscribed", body)
}

