import streamlit as st
from transformers import pipeline, AutoTokenizer, AutoModelForCausalLM
import torch
from fpdf import FPDF
from typing import Dict, Any, List
from dataclasses import dataclass
import concurrent.futures
import unicodedata

@dataclass
class BookMetadata:
    title: str
    author: str
    genre: str
    target_length: str = ""
    writing_style: str = ""
    target_audience: str = ""
    tone: List[str] = None
    complexity: int = 3

    def __post_init__(self):
        if self.tone is None:
            self.tone = []

class BookFormatter:
    def __init__(self, metadata: BookMetadata):
        self.metadata = metadata
        self.pdf = FPDF()
        self.pdf.add_font('DejaVu', '', 'DejaVuSansCondensed.ttf', uni=True)
        self.default_styles = {
            'title': {'font': 'DejaVu', 'size': 24, 'style': ''},
            'chapter': {'font': 'DejaVu', 'size': 16, 'style': ''},
            'body': {'font': 'DejaVu', 'size': 12, 'style': ''}
        }

    def clean_text(self, text: str) -> str:
        # Normalize unicode characters
        text = unicodedata.normalize('NFKD', text)
        # Replace problematic characters
        replacements = {
            '—': '-',
            '"': '"',
            '"': '"',
            ''': "'",
            ''': "'",
            '…': '...'
        }
        for old, new in replacements.items():
            text = text.replace(old, new)
        return text

    def format_pdf(self, content: Dict[str, str]) -> bytes:
        self.pdf.add_page()
        self._add_title()
        for chapter, text in content.items():
            self._add_chapter(chapter, self.clean_text(text))
        return self.pdf.output(dest='S').encode('latin-1')

    def _add_title(self):
        style = self.default_styles['title']
        self.pdf.set_font(style['font'], style['style'], style['size'])
        self.pdf.cell(0, 20, self.metadata.title, ln=True, align='C')

    def _add_chapter(self, title: str, text: str):
        self.pdf.add_page()
        style = self.default_styles['chapter']
        self.pdf.set_font(style['font'], style['style'], style['size'])
        self.pdf.cell(0, 15, title, ln=True)
        
        style = self.default_styles['body']
        self.pdf.set_font(style['font'], style['style'], style['size'])
        self.pdf.multi_cell(0, 10, text)

class ContentGenerator:
    def __init__(self):
        device = "cuda" if torch.cuda.is_available() else "cpu"
        model_name = "gpt2"
        self.tokenizer = AutoTokenizer.from_pretrained(model_name)
        self.model = AutoModelForCausalLM.from_pretrained(model_name).to(device)
        self.device = device

    @torch.no_grad()
    def generate_chapter(self, prompt: str, max_length: int = 1000) -> str:
        inputs = self.tokenizer(prompt, return_tensors="pt").to(self.device)
        outputs = self.model.generate(
            **inputs,
            max_length=max_length,
            num_return_sequences=1,
            no_repeat_ngram_size=3,
            do_sample=True,
            top_p=0.95,
            temperature=0.7
        )
        return self.tokenizer.decode(outputs[0], skip_special_tokens=True)

    def generate_chapters_parallel(self, prompts: List[str]) -> Dict[str, str]:
        with concurrent.futures.ThreadPoolExecutor() as executor:
            future_to_prompt = {
                executor.submit(self.generate_chapter, prompt): f"Chapter {i+1}"
                for i, prompt in enumerate(prompts)
            }
            chapters = {}
            for future in concurrent.futures.as_completed(future_to_prompt):
                chapter_title = future_to_prompt[future]
                chapters[chapter_title] = future.result()
        return chapters

@st.cache_resource
def get_content_generator():
    return ContentGenerator()

def main():
    st.set_page_config(page_title="Professional Book Generator", layout="wide")
    st.title("AI Book Generator")
    
    if 'step' not in st.session_state:
        st.session_state.step = 1

    # Rest of your UI code remains the same until content generation

    if st.session_state.step >= 2:
        st.header("2. Content Generation")
        
        with st.expander("Content Settings"):
            chapter_count = st.number_input("Number of Chapters", 5, 20, 10)
            
            if st.button("Generate Content"):
                generator = get_content_generator()
                prompts = [
                    f"Write Chapter {i+1} about {topic} in {writing_style} style"
                    for i in range(chapter_count)
                ]
                
                with st.spinner('Generating chapters in parallel...'):
                    chapters = generator.generate_chapters_parallel(prompts)
                
                st.session_state.book_content = chapters
                st.success("Content generated successfully!")

    # PDF generation code remains the same

if __name__ == "__main__":
    main()