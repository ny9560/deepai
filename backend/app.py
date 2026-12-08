import os
import io
import re
import math
import cv2
import base64
import urllib.parse
import numpy as np
from datetime import datetime, timedelta
from PIL import Image

import torch
import torch.nn as nn
from torchvision import models, transforms
import easyocr

from flask import Flask, render_template, request, jsonify, redirect, url_for, flash, session
from flask_login import LoginManager, login_user, logout_user, login_required, current_user
from werkzeug.security import generate_password_hash, check_password_hash
from flask_wtf.csrf import CSRFProtect

from models import db, User, ScanHistory

app = Flask(__name__)

# Security & App Configuration:
# Dynamic secret key ensures user MUST log in every time python app.py runs anew!
app.config['SECRET_KEY'] = os.urandom(24)
db_path = os.path.join(app.root_path, 'users.db')
app.config['SQLALCHEMY_DATABASE_URI'] = f'sqlite:///{db_path}'
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['SESSION_COOKIE_HTTPONLY'] = True
app.config['SESSION_COOKIE_SAMESITE'] = 'Lax'
app.config['REMEMBER_COOKIE_DURATION'] = timedelta(seconds=0)

# Initialize Extensions
db.init_app(app)
csrf = CSRFProtect(app)

login_manager = LoginManager()
login_manager.init_app(app)
login_manager.login_view = 'login_page'
login_manager.login_message = 'Please sign in to access DeepShield security features.'
login_manager.login_message_category = 'warning'

@login_manager.user_loader
def load_user(user_id):
    return db.session.get(User, int(user_id))

with app.app_context():
    db.create_all()

# ---------- Model Architecture & AI Engines ----------
def build_model():
    model = models.resnet18(weights=None)
    num_features = model.fc.in_features
    model.fc = nn.Linear(num_features, 2)
    return model

device = torch.device('cpu')
model_path = os.path.join(os.path.dirname(app.root_path), 'models', 'deepfake_model.pth')
if not os.path.exists(model_path):
    model_path = os.path.join(app.root_path, '..', 'models', 'deepfake_model.pth')

deepfake_model = build_model()
if os.path.exists(model_path):
    deepfake_model.load_state_dict(torch.load(model_path, map_location=device))
deepfake_model.eval()

ocr_reader = easyocr.Reader(['en'], gpu=False)

transform = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406],
                         std=[0.229, 0.224, 0.225])
])

def predict_deepfake(image):
    img_tensor = transform(image).unsqueeze(0).to(device)
    with torch.no_grad():
        output = deepfake_model(img_tensor)
        probs = torch.softmax(output, dim=1)
        confidence, predicted = torch.max(probs, 1)
    classes = ['fake', 'real']
    return classes[predicted.item()], confidence.item()

def extract_text_with_boxes(image):
    img_array = np.array(image)
    results = ocr_reader.readtext(img_array)
    extracted_lines = [text for (_, text, _) in results]
    full_text = " ".join(extracted_lines)
    return full_text, results, img_array

def annotate_image(img_array, ocr_results, detections):
    annotated = img_array.copy()
    all_sensitive_items = []
    for items in detections.values():
        all_sensitive_items.extend(items)

    for (bbox, text, confidence) in ocr_results:
        is_sensitive = any(item in text or text in item for item in all_sensitive_items if item)
        color = (239, 68, 68) if is_sensitive else (75, 85, 99)
        thickness = 3 if is_sensitive else 1

        pts = [tuple(map(int, point)) for point in bbox]
        for i in range(4):
            cv2.line(annotated, pts[i], pts[(i + 1) % 4], color, thickness)

    annotated_bgr = cv2.cvtColor(annotated, cv2.COLOR_RGB2BGR)
    _, buffer = cv2.imencode('.jpg', annotated_bgr)
    annotated_base64 = base64.b64encode(buffer).decode('utf-8')
    return annotated_base64

def detect_emails(text):
    cleaned = re.sub(r'\s*@\s*', '@', text)
    return re.findall(r'[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}', cleaned)

def detect_phone_numbers(text):
    matches = re.findall(r'(?:\+?\d{1,3}[-.\s]?)?\(?\d{3,5}\)?[-.\s]?\d{3,4}[-.\s]?\d{3,4}', text)
    return [m.strip() for m in matches if len(re.sub(r'\D', '', m)) >= 7]

def detect_urls(text):
    return re.findall(r'(?:https?://|www\.)[^\s]+', text)

def detect_api_keys(text):
    patterns = [r'AKIA[0-9A-Z]{16}', r'ghp_[A-Za-z0-9]{36}', r'sk-[A-Za-z0-9]{20,}', r'\b[A-Za-z0-9_\-]{32,}\b']
    found = []
    for p in patterns:
        found.extend(re.findall(p, text))
    return list(set(found))

def detect_password_like(text):
    return re.findall(r'\b(?:password|pwd|passcode)\b\s*[:=]\s*(\S+)', text, re.IGNORECASE)

def run_privacy_detection(text):
    return {
        'emails': detect_emails(text),
        'phone_numbers': detect_phone_numbers(text),
        'urls': detect_urls(text),
        'api_keys': detect_api_keys(text),
        'passwords': detect_password_like(text),
    }

def calculate_risk_score(deepfake_label, deepfake_confidence, detections):
    score = 0
    breakdown = {}
    deepfake_points = deepfake_confidence * 40 if deepfake_label == 'fake' else 0
    score += deepfake_points
    breakdown['deepfake_risk'] = round(deepfake_points, 2)

    weights = {'emails': 10, 'phone_numbers': 10, 'urls': 3, 'api_keys': 20, 'passwords': 20}
    for category, weight in weights.items():
        count = len(detections.get(category, []))
        points = min(count * weight, weight * 2)
        score += points
        breakdown[category] = points

    score = min(score, 100)
    level = 'High' if score >= 70 else 'Medium' if score >= 35 else 'Low'
    return {'overall_score': round(score, 2), 'risk_level': level, 'breakdown': breakdown}

COMMON_PASSWORDS = {
    '123456', 'password', '123456789', '12345678', '12345', 'qwerty',
    'abc123', 'password1', '111111', '123123', 'admin', 'letmein',
    'welcome', 'monkey', 'iloveyou', 'football', 'dragon', 'master'
}

def check_password_strength(password):
    score = 0
    issues = []
    strengths = []

    length = len(password)
    words = re.split(r'[-_\s]+', password)
    is_passphrase = len(words) >= 4 and all(len(w) >= 3 for w in words) and length >= 16

    if is_passphrase:
        score += 40
        strengths.append(f"Recognized as a strong passphrase ({len(words)} words)")
    elif length >= 12:
        score += 30
        strengths.append(f"Good length ({length} characters)")
    elif length >= 8:
        score += 15
        issues.append(f"Only {length} characters — aim for 12+ for stronger protection")
    else:
        issues.append(f"Too short ({length} characters) — use at least 8, ideally 12+")

    has_lower = bool(re.search(r'[a-z]', password))
    has_upper = bool(re.search(r'[A-Z]', password))
    has_digit = bool(re.search(r'\d', password))
    has_symbol = bool(re.search(r'[!@#$%^&*(),.?":{}|<>_\-+=]', password))

    variety_count = sum([has_lower, has_upper, has_digit, has_symbol])
    score += variety_count * 15

    if has_upper:
        strengths.append("Contains uppercase letters")
    else:
        issues.append("Missing uppercase letters (A-Z)")

    if has_lower:
        strengths.append("Contains lowercase letters")
    else:
        issues.append("Missing lowercase letters (a-z)")

    if has_digit:
        strengths.append("Contains numbers")
    else:
        issues.append("Missing numbers (0-9)")

    if has_symbol:
        strengths.append("Contains special characters")
    else:
        issues.append("Missing special characters (!@#$% etc.)")

    is_common = password.lower() in COMMON_PASSWORDS
    if is_common:
        score = min(score, 10)
        issues.insert(0, "This is one of the most commonly breached passwords in the world")

    has_repeats = bool(re.search(r'(.)\1{2,}', password))
    if has_repeats:
        score -= 10
        issues.append("Contains repeated characters (e.g. 'aaa', '111')")

    sequences = ['0123456789', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop']
    has_sequence = False
    for seq in sequences:
        for i in range(len(seq) - 2):
            if seq[i:i+3] in password.lower():
                has_sequence = True
                break
    if has_sequence:
        score -= 10
        issues.append("Contains a predictable sequence (e.g. 'abc', '123', 'qwe')")

    charset_size = (26 if has_lower else 0) + (26 if has_upper else 0) + (10 if has_digit else 0) + (32 if has_symbol else 0)
    if is_passphrase:
        charset_size = max(charset_size, 26)
    charset_size = max(charset_size, 1)
    entropy_bits = round(length * math.log2(charset_size), 1)
    score = max(0, min(100, score))

    if score >= 80:
        rating = 'Very Strong'
    elif score >= 60:
        rating = 'Strong'
    elif score >= 35:
        rating = 'Fair'
    else:
        rating = 'Weak'

    combinations = charset_size ** length
    guesses_per_second = 1_000_000_000
    seconds = combinations / guesses_per_second / 2

    if seconds < 1:
        crack_time = "Instantly"
    elif seconds < 60:
        crack_time = f"{seconds:.0f} seconds"
    elif seconds < 3600:
        crack_time = f"{seconds/60:.0f} minutes"
    elif seconds < 86400:
        crack_time = f"{seconds/3600:.0f} hours"
    elif seconds < 31536000:
        crack_time = f"{seconds/86400:.0f} days"
    elif seconds < 31536000 * 100:
        crack_time = f"{seconds/31536000:.0f} years"
    else:
        crack_time = "Centuries+"

    if not issues:
        issues.append("No issues detected — this is a strong password!")

    return {
        'score': score,
        'rating': rating,
        'issues': issues,
        'strengths': strengths,
        'crack_time': crack_time,
        'is_common': is_common,
        'entropy_bits': entropy_bits,
        'is_passphrase': is_passphrase
    }

SUSPICIOUS_KEYWORDS = [
    'verify', 'secure', 'account', 'update',
    'confirm', 'login', 'signin',
    'banking', 'suspended', 'urgent'
]

SUSPICIOUS_TLDS = [
    '.xyz', '.top', '.click',
    '.club', '.work', '.gq',
    '.tk', '.ml'
]

URL_SHORTENERS = [
    'bit.ly', 'tinyurl.com',
    'goo.gl', 't.co',
    'ow.ly', 'is.gd',
    'buff.ly'
]

def check_url_safety(url):
    score = 100
    flags = []

    if not url.startswith(('http://', 'https://')):
        url = 'http://' + url

    parsed = urllib.parse.urlparse(url)
    domain = parsed.netloc.lower()
    full_url_lower = url.lower()

    ip_pattern = r'^\d{1,3}(\.\d{1,3}){3}$'
    domain_no_port = domain.split(':')[0]

    if re.match(ip_pattern, domain_no_port):
        score -= 35
        flags.append("Uses a raw IP address instead of a domain name")

    subdomain_count = domain_no_port.count('.')
    if subdomain_count >= 3:
        score -= 20
        flags.append(f"Unusually complex domain structure ({subdomain_count} subdomains)")

    found_keywords = [kw for kw in SUSPICIOUS_KEYWORDS if kw in full_url_lower]
    if found_keywords:
        score -= 15
        flags.append(f"Contains suspicious keywords: {', '.join(found_keywords)}")

    for tld in SUSPICIOUS_TLDS:
        if domain_no_port.endswith(tld):
            score -= 20
            flags.append(f"Uses suspicious TLD: {tld}")
            break

    is_shortener = any(short in domain_no_port for short in URL_SHORTENERS)
    if is_shortener:
        score -= 15
        flags.append("Uses a URL shortener")

    if parsed.scheme != 'https':
        score -= 10
        flags.append("Does not use HTTPS")

    if '@' in url:
        score -= 25
        flags.append("Contains @ symbol which may disguise destination")

    score = max(0, min(100, score))

    if score >= 80:
        verdict = "Safe"
    elif score >= 50:
        verdict = "Caution"
    else:
        verdict = "Dangerous"

    if not flags:
        flags.append("No obvious red flags detected")

    return {
        'score': score,
        'verdict': verdict,
        'flags': flags,
        'domain': domain_no_port,
        'is_shortener': is_shortener
    }

def redact_text(text, detections):
    redacted = text
    for category, items in detections.items():
        for item in items:
            if item:
                mask = '*' * len(item)
                redacted = redacted.replace(item, mask)
    return redacted

# Helper for history recording
def record_scan_history(module_name, result_str, risk_score_val):
    if current_user.is_authenticated:
        try:
            record = ScanHistory(
                user_id=current_user.id,
                module=module_name,
                result=result_str,
                risk_score=float(risk_score_val),
                timestamp=datetime.utcnow()
            )
            db.session.add(record)
            db.session.commit()
        except Exception as e:
            db.session.rollback()
            print(f"Error saving scan history: {e}")

# ---------- Page Routes ----------
@app.route('/')
def home():
    if current_user.is_authenticated:
        return redirect(url_for('dashboard'))
    return redirect(url_for('login_page'))

@app.route('/login', methods=['GET', 'POST'])
def login_page():
    if current_user.is_authenticated:
        return redirect(url_for('dashboard'))

    error = None
    if request.method == 'POST':
        email = request.form.get('email', '').strip()
        password = request.form.get('password', '')
        # Force non-persistent session cookie so running the app anew always asks to login
        remember = False

        if not email or not password:
            error = 'Invalid Email or Password'
        else:
            user = User.query.filter_by(email=email.lower()).first()
            if not user or not check_password_hash(user.password_hash, password):
                error = 'Invalid Email or Password'
            else:
                login_user(user, remember=remember)
                next_page = request.args.get('next')
                return redirect(next_page if next_page and next_page.startswith('/') else url_for('dashboard'))

    return render_template('login.html', error=error)

@app.route('/register', methods=['GET', 'POST'])
def register_page():
    if current_user.is_authenticated:
        return redirect(url_for('dashboard'))

    error = None
    if request.method == 'POST':
        full_name = request.form.get('full_name', '').strip()
        email = request.form.get('email', '').strip().lower()
        password = request.form.get('password', '')
        confirm_password = request.form.get('confirm_password', '')

        # Validations
        if not full_name or not email or not password or not confirm_password:
            error = 'All fields are required.'
        elif not re.match(r'^[^\s@]+@[^\s@]+\.[^\s@]+$', email):
            error = 'Please enter a valid email address.'
        elif len(password) < 8:
            error = 'Password must be at least 8 characters long.'
        elif password != confirm_password:
            error = 'Passwords do not match.'
        elif User.query.filter_by(email=email).first():
            error = 'An account with this email already exists.'
        else:
            hashed_pw = generate_password_hash(password)
            new_user = User(
                full_name=full_name,
                email=email,
                password_hash=hashed_pw,
                created_at=datetime.utcnow()
            )
            db.session.add(new_user)
            db.session.commit()
            flash('Account created successfully! Please sign in.', 'success')
            return redirect(url_for('login_page'))

    return render_template('register.html', error=error)

@app.route('/logout')
@login_required
def logout():
    logout_user()
    session.clear()
    flash('You have been logged out.', 'info')
    return redirect(url_for('login_page'))

@app.route('/dashboard')
@login_required
def dashboard():
    user_scans = ScanHistory.query.filter_by(user_id=current_user.id).all()

    total_scans = len(user_scans)
    deepfakes_detected = sum(1 for s in user_scans if s.module == 'Image Analysis' and s.result.lower() in ['deepfake', 'fake'])
    privacy_risks = sum(1 for s in user_scans if s.module == 'Text Scanner' and (s.risk_score >= 35 or 'high' in s.result.lower() or 'medium' in s.result.lower()))
    weak_passwords = sum(1 for s in user_scans if s.module == 'Password Checker' and s.result.lower() in ['weak', 'fair'])
    dangerous_urls = sum(1 for s in user_scans if s.module == 'URL Checker' and s.result.lower() in ['dangerous', 'caution'])

    recent_scans = ScanHistory.query.filter_by(user_id=current_user.id).order_by(ScanHistory.timestamp.desc()).limit(10).all()

    stats = {
        'total_scans': total_scans,
        'deepfakes_detected': deepfakes_detected,
        'privacy_risks': privacy_risks,
        'weak_passwords': weak_passwords,
        'dangerous_urls': dangerous_urls
    }

    return render_template('dashboard.html', stats=stats, recent_scans=recent_scans)

@app.route('/profile', methods=['GET', 'POST'])
@login_required
def profile():
    if request.method == 'POST':
        full_name = request.form.get('full_name', '').strip()
        email = request.form.get('email', '').strip().lower()
        new_password = request.form.get('new_password', '')
        confirm_password = request.form.get('confirm_password', '')

        if not full_name or not email:
            flash('Name and Email are required.', 'danger')
        elif not re.match(r'^[^\s@]+@[^\s@]+\.[^\s@]+$', email):
            flash('Please enter a valid email address.', 'danger')
        else:
            existing_user = User.query.filter_by(email=email).first()
            if existing_user and existing_user.id != current_user.id:
                flash('Email is already in use by another account.', 'danger')
            else:
                current_user.full_name = full_name
                current_user.email = email

                if new_password:
                    if len(new_password) < 8:
                        flash('New password must be at least 8 characters long.', 'danger')
                        return redirect(url_for('profile'))
                    if new_password != confirm_password:
                        flash('New passwords do not match.', 'danger')
                        return redirect(url_for('profile'))
                    current_user.password_hash = generate_password_hash(new_password)

                db.session.commit()
                flash('Profile updated successfully!', 'success')
                return redirect(url_for('profile'))

    total_scans = ScanHistory.query.filter_by(user_id=current_user.id).count()
    return render_template('profile.html', user=current_user, total_scans=total_scans)

@app.route('/image')
@login_required
def image_page():
    return render_template('image.html')

@app.route('/text')
@login_required
def text_page():
    return render_template('text.html')

@app.route('/password')
@login_required
def password_page():
    return render_template('password.html')

@app.route('/url')
@login_required
def url_page():
    return render_template('url.html')

# ---------- API Routes (with automatic history recording) ----------
@app.route('/analyze', methods=['POST'])
@login_required
def analyze():
    file = request.files['image']
    image = Image.open(io.BytesIO(file.read())).convert('RGB')

    deepfake_label, deepfake_confidence = predict_deepfake(image)
    extracted_text, ocr_results, img_array = extract_text_with_boxes(image)
    detections = run_privacy_detection(extracted_text)
    risk_result = calculate_risk_score(deepfake_label, deepfake_confidence, detections)
    annotated_image = annotate_image(img_array, ocr_results, detections)

    res_label = 'Deepfake' if deepfake_label == 'fake' else 'Authentic'
    record_scan_history('Image Analysis', res_label, risk_result['overall_score'])

    return jsonify({
        'deepfake_label': deepfake_label,
        'deepfake_confidence': deepfake_confidence,
        'extracted_text': extracted_text,
        'detections': detections,
        'risk': risk_result,
        'annotated_image': annotated_image
    })

@app.route('/scan-text', methods=['POST'])
@login_required
def scan_text():
    data = request.get_json() or {}
    text = data.get('text', '')
    detections = run_privacy_detection(text)

    total_found = sum(len(v) for v in detections.values())
    risk_score = min(total_found * 15, 100)
    risk_level = 'High' if risk_score >= 70 else 'Medium' if risk_score >= 35 else 'Low'
    redacted_text = redact_text(text, detections)

    res_label = f"{risk_level} Risk"
    record_scan_history('Text Scanner', res_label, risk_score)

    return jsonify({
        'detections': detections,
        'total_found': total_found,
        'risk_score': risk_score,
        'risk_level': risk_level,
        'redacted_text': redacted_text
    })

@app.route('/check-password', methods=['POST'])
@login_required
def check_password():
    data = request.get_json() or {}
    password = data.get('password', '')
    result = check_password_strength(password)

    record_scan_history('Password Checker', result['rating'], result['score'])
    return jsonify(result)

@app.route('/check-url', methods=['POST'])
@login_required
def check_url():
    data = request.get_json() or {}
    url = data.get('url', '').strip()
    result = check_url_safety(url)

    record_scan_history('URL Checker', result['verdict'], result['score'])
    return jsonify(result)

if __name__ == '__main__':
    app.run(debug=True, port=5000)