import unittest

from src.stats import mean


class MeanTests(unittest.TestCase):
    def test_empty(self):
        self.assertEqual(mean([]), 0.0)

    def test_fraction(self):
        self.assertEqual(mean([2, 3]), 2.5)
