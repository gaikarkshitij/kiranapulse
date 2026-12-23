from __future__ import annotations

import asyncio
import os
import socket

import uvicorn


def _bind_dual_stack(port: int) -> list[socket.socket]:
    sockets: list[socket.socket] = []
    # Dual-stack IPv6 socket accepting both IPv4-mapped and native IPv6 connections
    try:
        s6 = socket.socket(socket.AF_INET6, socket.SOCK_STREAM)
        s6.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s6.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
            s6.bind(("::", port))
            s6.listen(128)
            sockets.append(s6)
            return sockets
        except OSError:
            # Fallback: bind separate IPv4 + IPv6-only sockets
            s6.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
            s6.bind(("::", port))
            s6.listen(128)
            sockets.append(s6)
    except OSError:
        pass

    s4 = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s4.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s4.bind(("0.0.0.0", port))
    s4.listen(128)
    sockets.append(s4)
    return sockets


async def main() -> None:
    port = int(os.environ.get("KIRANAPULSE_PORT", "8765"))
    sockets = _bind_dual_stack(port)
    config = uvicorn.Config("app.main:app", host="0.0.0.0", port=port, log_level="info")
    server = uvicorn.Server(config)
    await server.serve(sockets=sockets)


if __name__ == "__main__":
    asyncio.run(main())
