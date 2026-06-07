import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/apiAuth";
import {
  getOpenAiCompatibleConfig,
  setOpenAiCompatibleConfig,
  deleteOpenAiCompatibleConfig,
  isConfigured,
} from "@/lib/openai-compatible";

/**
 * GET - Retrieve the current OpenAI-compatible provider config (masked)
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request);
  if (!auth.success) return auth.response;

  try {
    const configured = await isConfigured(auth.userId);
    if (!configured) {
      return NextResponse.json({ configured: false });
    }

    const config = await getOpenAiCompatibleConfig(auth.userId);
    if (!config) {
      return NextResponse.json({ configured: false });
    }

    return NextResponse.json({
      configured: true,
      baseUrl: config.baseUrl,
      model: config.model,
      apiKeyMasked: maskKey(config.apiKey),
    });
  } catch (error) {
    console.error("Error fetching custom provider config:", error);
    return NextResponse.json(
      { error: "Failed to fetch configuration" },
      { status: 500 }
    );
  }
}

/**
 * POST - Save the custom provider config
 */
export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request);
  if (!auth.success) return auth.response;

  try {
    const body = await request.json();
    const { baseUrl, apiKey, model } = body;

    if (!baseUrl || !apiKey || !model) {
      return NextResponse.json(
        { error: "baseUrl, apiKey, and model are required" },
        { status: 400 }
      );
    }

    await setOpenAiCompatibleConfig(auth.userId, {
      baseUrl: baseUrl.trim(),
      apiKey: apiKey.trim(),
      model: model.trim(),
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error saving custom provider config:", error);
    return NextResponse.json(
      { error: "Failed to save configuration" },
      { status: 500 }
    );
  }
}

/**
 * DELETE - Remove the custom provider config
 */
export async function DELETE(request: NextRequest) {
  const auth = await authenticateRequest(request);
  if (!auth.success) return auth.response;

  try {
    await deleteOpenAiCompatibleConfig(auth.userId);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting custom provider config:", error);
    return NextResponse.json(
      { error: "Failed to delete configuration" },
      { status: 500 }
    );
  }
}

function maskKey(key: string): string {
  if (key.length <= 4) return "****";
  return "•".repeat(Math.min(key.length - 4, 20)) + key.slice(-4);
}
