/* eslint-disable react-refresh/only-export-components */
import { useState } from "react";
import { getChefChatResponse, type ChatTurn } from "@/services/ai";
import ChatMessage from "@/components/ChatMessage";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

export function meta() {
    return [
        { title: "Chat - Friendly Meals" },
        { name: "description", content: "Chat about cooking with AI" },
    ];
}

export default function ChatPage() {
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState("");
    const [history, setHistory] = useState<
        Array<ChatTurn & { timestamp: number }>
    >([]);

    async function sendMessage(message: string) {
        const userMessage = { role: "user" as const, message, timestamp: Date.now() };
        const pendingMessage = { role: "model" as const, message: "...", timestamp: Date.now() + 1 };
        setLoading(true);
        setHistory((previous) => [...previous, userMessage, pendingMessage]);
        try {
            const response = await getChefChatResponse([
                ...history.slice(-19).map(({ role, message: content }) => ({ role, message: content })),
                { role: "user", message },
            ]);
            setHistory((previous) => previous.map((item) =>
                item.timestamp === pendingMessage.timestamp
                    ? { ...item, message: response }
                    : item
            ));
        } catch (error) {
            const message = error instanceof Error ? error.message : "The AI request failed.";
            setHistory((previous) => previous.map((item) =>
                item.timestamp === pendingMessage.timestamp
                    ? { ...item, message: `I couldn't get a response: ${message}` }
                    : item
            ));
        } finally {
            setLoading(false);
        }
    }

    return (
        <Card className="h-[600px] flex flex-col max-w-2xl mx-auto">
            <CardHeader>
                <CardTitle>Chat with Chef AI</CardTitle>
            </CardHeader>
            <CardContent className="flex-1 overflow-auto p-4 space-y-4">
                {history.map((historyItem) => (
                    <ChatMessage
                        key={`${historyItem.timestamp}:${historyItem.role}`}
                        {...historyItem}
                    />
                ))}
                <div style={{ overflowAnchor: "auto", height: "1px" }}></div>
            </CardContent>
            <CardFooter className="border-t">
                <form
                    className="flex w-full gap-2"
                    onSubmit={async (e) => {
                        e.preventDefault();
                        const trimmedMessage = message.trim();
                        if (!trimmedMessage) return;
                        setMessage("");
                        await sendMessage(trimmedMessage);
                    }}
                >
                    <Input
                        className="flex-1"
                        disabled={loading}
                        type="text"
                        id="user-message"
                        name="user-message"
                        placeholder="Ask for a recipe..."
                        autoFocus
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                    />
                    <Button type="submit" disabled={loading || !message.trim()}>
                        {loading && <Spinner className="mr-2 h-4 w-4" />}
                        {loading ? "Sending..." : "Send"}
                    </Button>
                </form>
            </CardFooter>
        </Card>
    );
};
