import streamlit as st

st.set_page_config(page_title="DeepShield AI", layout="wide")
st.title("DeepShield AI")
st.write("Streamlit wrapper ready. Connect your inference/detection functions here.")

uploaded_file = st.file_uploader("Upload an image or file to analyze", type=["png", "jpg", "jpeg", "webp"])
if uploaded_file is not None:
    st.image(uploaded_file, caption="Uploaded Input", use_container_width=True)
    if st.button("Analyze"):
        st.info("Hook your model / OCR / detection function here.")
