"""Local preview server. Usage: python serve.py [port]"""
import functools, http.server, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


class Handler(http.server.SimpleHTTPRequestHandler):
    # Windows can map these to the wrong type in the registry, which breaks the page.
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript",
                      ".wasm": "application/wasm", ".onnx": "application/octet-stream"}


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # the default of 5 drops requests when a page loads many files


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    server = Server(("127.0.0.1", port), functools.partial(Handler, directory=ROOT))
    print(f"AutismVision V2:  http://localhost:{port}/\nPress Ctrl+C to stop.", flush=True)
    server.serve_forever()
