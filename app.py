import streamlit as st
import requests
import json
from datetime import datetime
from fpdf import FPDF
import os
from dotenv import load_dotenv
from transformers import pipeline, AutoTokenizer, AutoModelForCausalLM
import torch
from PIL import Image
import textwrap
import re
from typing import List, Dict
import numpy as np

# Load environment variables
load_dotenv()
PIXABAY_API_KEY = os.getenv('PIXABAY_API_KEY')

def initialize_session_state():
    if 'current_page' not in st.session_state:
        st.session_state.current_page = 'main'
    if 'book_content' not in st.session_state:
        st.session_state.book_content = {}

def get_pixabay_image(api_key, query):
    url = f"https://pixabay.com/api/?key={api_key}&q={query}&image_type=photo"
    response = requests.get(url)
    if response.status_code == 200:
        data = response.json()
        if data['hits']:
            return data['hits'][0]['largeImageURL']
    return None

class BookGenerator:
    def __init__(self):
        # Initialize various models
        self.summarizer = pipeline("summarization", model="facebook/bart-large-cnn")
        self.grammar_checker = pipeline("text2text-generation", model="prithivida/grammar_error_correcter_v1")
        
        # Initialize Llama-2 for creative writing
        self.tokenizer = AutoTokenizer.from_pretrained("meta-llama/Llama-2-7b-chat-hf")
        self.model = AutoModelForCausalLM.from_pretrained(
            "meta-llama/Llama-2-7b-chat-hf",
            torch_dtype=torch.float16,
            device_map="auto"
        )
        
        # Initialize fact-checking model
        self.fact_checker = pipeline("text-classification", model="facebook/bart-large-mnli")

    def generate_chapter_content(self, chapter_title: str, style: str, genre: str, 
                               word_count: int, include_facts: bool = True) -> str:
        # Create prompt based on style and genre
        prompt = self._create_writing_prompt(chapter_title, style, genre)
        
        # Generate initial content using Llama-2
        inputs = self.tokenizer(prompt, return_tensors="pt").to(self.model.device)
        outputs = self.model.generate(
            inputs.input_ids,
            max_length=word_count//4,  # Adjust token count based on word count
            temperature=0.7,
            top_p=0.9,
            num_return_sequences=1
        )
        content = self.tokenizer.decode(outputs[0], skip_special_tokens=True)
        
        # Add supporting facts if requested
        if include_facts:
            facts = self._generate_supporting_facts(chapter_title, content)
            content = self._integrate_facts(content, facts)
        
        # Check grammar and improve writing
        content = self._improve_writing(content)
        
        return content

    def _create_writing_prompt(self, chapter_title: str, style: str, genre: str) -> str:
        style_prompts = {
            "48 Laws of Power Style": "Write in a commanding, analytical tone with historical examples and clear principles.",
            "The Prince Style": "Write in a pragmatic, advisory tone with political insights and strategic wisdom.",
            "Modern Business Book": "Write in a professional tone with contemporary examples and actionable insights.",
            "Self-Help Book": "Write in an encouraging, instructive tone with practical advice and relatable examples.",
            "Novel": "Write in an engaging narrative style with vivid descriptions and character development."
        }
        
        base_prompt = f"""Write a chapter titled "{chapter_title}" in the style of {style}.
        Genre: {genre}
        Style notes: {style_prompts[style]}
        
        The chapter should be well-structured, engaging, and incorporate relevant examples and insights.
        """
        return base_prompt

    def _generate_supporting_facts(self, topic: str, content: str) -> List[str]:
        # Use fact-checking model to verify and generate supporting facts
        facts = []
        key_points = self.summarizer(content, max_length=100, min_length=30, do_sample=False)
        
        for point in key_points:
            fact_check = self.fact_checker(point['summary_text'])
            if fact_check[0]['label'] == 'ENTAILMENT':
                facts.append(point['summary_text'])
        
        return facts

    def _improve_writing(self, content: str) -> str:
        # Improve grammar and writing quality
        chunks = textwrap.wrap(content, 500)  # Split into chunks due to model limitations
        improved_chunks = []
        
        for chunk in chunks:
            corrected = self.grammar_checker(chunk)[0]['generated_text']
            improved_chunks.append(corrected)
        
        return " ".join(improved_chunks)

    def _integrate_facts(self, content: str, facts: List[str]) -> str:
        # Intelligently integrate supporting facts into the content
        paragraphs = content.split('\n\n')
        enhanced_paragraphs = []
        
        for i, paragraph in enumerate(paragraphs):
            enhanced_paragraphs.append(paragraph)
            if i < len(facts):
                enhanced_paragraphs.append(f"\nSupporting evidence: {facts[i]}\n")
        
        return "\n\n".join(enhanced_paragraphs)

class EnhancedPDF(FPDF):
    def __init__(self, template_style: str):
        super().__init__()
        self.template_style = template_style
        self.set_margins(25, 25, 25)  # Professional margins
        
    def header(self):
        self.set_font('Arial', 'B', 12)
        self.cell(0, 10, self.title, 0, 1, 'C')
        self.ln(10)
        
    def footer(self):
        self.set_y(-15)
        self.set_font('Arial', 'I', 8)
        self.cell(0, 10, f'Page {self.page_no()}', 0, 0, 'C')
        
    def chapter_title(self, title: str):
        self.add_page()
        self.set_font('Arial', 'B', 16)
        self.cell(0, 20, title, 0, 1, 'L')
        self.ln(10)
        
    def chapter_body(self, content: str):
        self.set_font('Arial', '', 12)
        self.multi_cell(0, 10, content)
        self.ln()

def main():
    st.set_page_config(page_title="Advanced AI Book Generator", layout="wide")
    
    # Initialize book generator
    if 'book_generator' not in st.session_state:
        st.session_state.book_generator = BookGenerator()
    
    # Enhanced book templates
    book_templates = {
        "48 Laws of Power Style": {
            "min": 80000, "max": 100000, "chapters": 48,
            "structure": "law-based",
            "example_chapters": ["The Law of Power", "The Art of Deception", "Strategic Patience"]
        },
        "The Prince Style": {
            "min": 40000, "max": 50000, "chapters": 26,
            "structure": "advisory",
            "example_chapters": ["On Leadership", "On Strategy", "On Alliances"]
        },
        "Modern Business Book": {
            "min": 50000, "max": 70000, "chapters": 12,
            "structure": "practical",
            "example_chapters": ["Market Analysis", "Growth Strategies", "Innovation Principles"]
        },
        "Self-Help Book": {
            "min": 40000, "max": 60000, "chapters": 10,
            "structure": "progressive",
            "example_chapters": ["Understanding Yourself", "Building Habits", "Achieving Goals"]
        },
        "Novel": {
            "min": 70000, "max": 100000, "chapters": 20,
            "structure": "narrative",
            "example_chapters": ["The Beginning", "Rising Action", "Climax"]
        }
    }
    
    if st.session_state.current_page == 'main':
        st.header("Welcome to AI Book Generator")
        st.write("Create professional books and novels with AI assistance")
        
        template = st.selectbox("Choose your book template:", list(book_templates.keys()))
        if template:
            st.write(f"Typical word count: {book_templates[template]['min']} - {book_templates[template]['max']}")
            st.write(f"Recommended chapters: {book_templates[template]['chapters']}")
    
    if st.session_state.current_page == 'book settings':
        st.header("Advanced Book Settings")
        
        col1, col2 = st.columns(2)
        
        with col1:
            title = st.text_input("Book Title")
            genre = st.selectbox("Genre", [
                "Business", "Self-Help", "Philosophy", "Fiction", "Non-Fiction",
                "Historical", "Scientific", "Political", "Educational", "Biographical"
            ])
            template = st.selectbox("Writing Style Template", list(book_templates.keys()))
            
        with col2:
            word_count = st.slider("Total Words", 
                                 min_value=20000,
                                 max_value=150000,
                                 value=50000,
                                 step=1000)
            
            num_chapters = st.number_input("Number of Chapters",
                                         min_value=5,
                                         max_value=50,
                                         value=book_templates[template]["chapters"])
        
        # Custom chapter titles
        st.subheader("Custom Chapter Titles")
        chapter_titles = []
        cols = st.columns(3)
        for i in range(num_chapters):
            col_idx = i % 3
            with cols[col_idx]:
                default_title = f"Chapter {i+1}: {book_templates[template]['example_chapters'][i % len(book_templates[template]['example_chapters'])]}"
                chapter_titles.append(st.text_input(f"Chapter {i+1}", value=default_title))
        
        st.session_state.book_content = {
            'title': title,
            'genre': genre,
            'template': template,
            'total_words': word_count,
            'num_chapters': num_chapters,
            'chapter_titles': chapter_titles
        }
    
    elif st.session_state.current_page == 'generate':
        if not st.session_state.book_content:
            st.warning("Please configure your book settings first!")
            return
            
        st.header("Generate Your Book")
        st.write("Current Settings:")
        st.write(st.session_state.book_content)
        
        if st.button("Generate Book"):
            with st.spinner("Generating your book..."):
                content = generate_book_content(st.session_state.book_content)
                st.session_state.book_content['generated_content'] = content
                st.success("Book generated successfully!")
    
    elif st.session_state.current_page == 'download':
        if 'generated_content' not in st.session_state.book_content:
            st.warning("Please generate your book content first!")
            return
            
        st.header("Download Your Book")
        
        if st.button("Generate PDF"):
            with st.spinner("Creating PDF..."):
                output_path = "generated_book.pdf"
                create_pdf(st.session_state.book_content['generated_content'], output_path)
                
                with open(output_path, "rb") as pdf_file:
                    st.download_button(
                        label="Download PDF",
                        data=pdf_file,
                        file_name="generated_book.pdf",
                        mime="application/pdf"
                    )

if __name__ == "__main__":
    main()