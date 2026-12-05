import socket
for p in (8000, 8082, 8765, 9000, 18000):
    s = socket.socket()
    try:
        s.bind(("127.0.0.1", p)); print(p, "livre")
    except OSError as e:
        print(p, "ERRO", e.winerror)
    finally:
        s.close()
