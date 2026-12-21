import json
from pathlib import Path
import struct
import tempfile
import unittest

from prometheus_text import atomic_publish
from publish_nginx import advance, new_checkpoint, parse_frames, read_checkpoint, render

ACCESS = (b'{"u":"/api/storefront/products/a-user-specific-slug?secret=x","s":429,"b":312,'
          b'"rt":0.31,"urt":"-","uc":"BYPASS","ip":"192.0.2.25"}')


def event(second, data=ACCESS, stream="1"):
    return (f"2026-12-20T17:30:{second:02}.000000000Z", stream, data)


class NginxMonitoring(unittest.TestCase):
    def test_source_frames_and_truncated_input(self):
        stamp, _, line = event(1)
        payload = stamp.encode() + b" " + line + b"\n"
        frame = struct.pack(">B3xI", 1, len(payload)) + payload
        self.assertEqual(list(parse_frames(frame)), [event(1)])
        with self.assertRaises(ValueError):
            list(parse_frames(frame[:-1]))

    def test_overlap_idle_duplicate_timestamp_and_privacy(self):
        s = new_checkpoint(100)
        advance(s, "one", [event(1)], 100)
        advance(s, "one", [event(1), event(2), event(2)], 130)
        advance(s, "one", [event(2), event(2)], 160)
        self.assertEqual(s["http"]["requests"], 2)
        self.assertEqual(s["http"]["http_429"], 2)
        self.assertEqual(s["http"]["gaps"], 0)
        text = render(s, 160)
        self.assertIn('sneakerstore_nginx_route_requests_total{route="storefront_product_detail"} 2', text)
        self.assertIn('sneakerstore_nginx_request_duration_seconds_bucket{le="+Inf"} 2', text)
        for private in ("secret", "a-user-specific-slug", "192.0.2.25"):
            self.assertNotIn(private, text)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "nginx.prom"
            atomic_publish(path, text)
            self.assertEqual(read_checkpoint(path, 160), s)

    def test_rotation_restart_and_parser_loss(self):
        s = new_checkpoint(100)
        advance(s, "one", [event(1)], 100)
        advance(s, "one", [event(3)], 130)
        self.assertEqual((s["http"]["gaps"], s["http"]["requests"], s["coverage"]), (1, 0, 130))
        advance(s, "one", [event(3), event(4, b"malformed")], 160)
        self.assertEqual((s["http"]["parse_errors"], s["coverage"]), (1, 160))
        advance(s, "two", [event(5)], 190)
        self.assertEqual((s["http"]["gaps"], s["http"]["requests"], s["coverage"]), (2, 0, 190))

    def test_upstream_retry_samples_and_error_log(self):
        s = new_checkpoint(100)
        advance(s, "one", [event(1)], 100)
        data = ACCESS.replace(b'"urt":"-"', b'"urt":"0.002, 0.2 : 0.3"')
        advance(s, "one", [event(1), event(2, data),
                           event(2, b"2026/12/20 17:30:02 [warn] hidden", "2")], 130)
        self.assertEqual(s["http"]["error_lines"], 1)
        self.assertEqual(s["upstream"]["n"][-1], 3)
        self.assertAlmostEqual(s["upstream"]["sum"], 0.502)


if __name__ == "__main__":
    unittest.main()
