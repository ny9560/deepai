import os
os.environ["OMP_NUM_THREADS"] = "1"
os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["MKL_NUM_THREADS"] = "1"

import easyocr
print("Starting EasyOCR reader creation...")
reader = easyocr.Reader(['en'], gpu=False)
print("Reader created successfully!")
import easyocr
print("Starting EasyOCR reader creation...")
reader = easyocr.Reader(['en'], gpu=False)
print("Reader created successfully!")