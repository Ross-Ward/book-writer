# book_generator.py
from sumy.parsers.plaintext import PlaintextParser
from sumy.nlp.tokenizers import Tokenizer
from sumy.summarizers.lsa import LsaSummarizer
import streamlit as st
import torch
from transformers import pipeline, AutoTokenizer, AutoModelForCausalLM
from fpdf import FPDF
import nltk
import spacy
from dataclasses import dataclass
from typing import Dict, List, Optional
import concurrent.futures
import pandas as pd
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from gensim.summarization import summarize
import hashlib
import logging
import json
import os
from datetime import datetime
import zipfile
from docx import Document
import markdown
import re
from pathlib import Path
import threading
import queue
import time
import uuid
from collections import defaultdict

# Download required NLTK data
nltk.download('punkt')
nltk.download('averaged_perceptron_tagger')
nltk.download('wordnet')

# Initialize spaCy
nlp = spacy.load('en_core_web_sm')

@dataclass
class BookMetadata:
    title: str
    author: str
    genre: str
    language: str = "en"
    target_length: str = ""
    writing_style: str = ""
    target_audience: str = ""
    tone: List[str] = None
    complexity: int = 3
    version: str = "1.0"
    created_at: str = datetime.now().isoformat()
    
    def __post_init__(self):
        self.id = str(uuid.uuid4())
        if self.tone is None:
            self.tone = []

class ContentAnalyzer:
    def __init__(self):
        self.vectorizer = TfidfVectorizer()
        
    def check_plagiarism(self, text: str) -> float:
        # Simple similarity-based plagiarism check
        doc = nlp(text)
        sentences = [sent.text for sent in doc.sents]
        if len(sentences) < 2:
            return 0.0
        vectors = self.vectorizer.fit_transform(sentences)
        similarity_matrix = (vectors * vectors.T).toarray()
        return float(np.mean(similarity_matrix))
    
    def analyze_readability(self, text: str) -> Dict:
        doc = nlp(text)
        words = len([token.text for token in doc if not token.is_punct])
        sentences = len(list(doc.sents))
        return {
            'flesch_score': self._calculate_flesch_score(words, sentences, doc),
            'complexity_score': self._calculate_complexity(doc),
            'word_count': words,
            'sentence_count': sentences
        }
    
    def _calculate_flesch_score(self, words: int, sentences: int, doc) -> float:
        if sentences == 0 or words == 0:
            return 0.0
        syllables = sum([self._count_syllables(token.text) for token in doc])
        return 206.835 - 1.015 * (words/sentences) - 84.6 * (syllables/words)
    
    def _count_syllables(self, word: str) -> int:
        return len(re.findall('[aiouy]+e*|e(?!d$|ly).|[td]ed|le$', word.lower()))
    
    def _calculate_complexity(self, doc) -> float:
        complex_words = len([token for token in doc if len(token.text) > 6])
        return complex_words / len(doc) if len(doc) > 0 else 0

class BookFormatter:
    def __init__(self, metadata: BookMetadata):
        self.metadata = metadata
        self.pdf = FPDF()
        self._setup_fonts()
        self._setup_styles()
        
    def _setup_fonts(self):
        fonts_path = Path("fonts")
        fonts_path.mkdir(exist_ok=True)
        default_font = "DejaVuSansCondensed.ttf"
        if not (fonts_path / default_font).exists():
            # Use built-in font as fallback
            self.font_family = 'Arial'
            self.unicode_font = False
        else:
            self.pdf.add_font('DejaVu', '', str(fonts_path / default_font), uni=True)
            self.font_family = 'DejaVu'
            self.unicode_font = True
    
    def _setup_styles(self):
        self.styles = {
            'title': {'size': 24, 'style': 'B'},
            'chapter': {'size': 16, 'style': 'B'},
            'body': {'size': 12, 'style': ''},
            'header': {'size': 10, 'style': 'I'},
            'footer': {'size': 8, 'style': ''}
        }

class ContentGenerator:
    def __init__(self):
        self.setup_model()
        self.analyzer = ContentAnalyzer()
        self.cache = {}
        
    def setup_model(self):
        device = "cuda" if torch.cuda.is_available() else "cpu"
        model_name = "gpt2"
        self.tokenizer = AutoTokenizer.from_pretrained(model_name)
        self.model = AutoModelForCausalLM.from_pretrained(model_name).to(device)
        self.device = device

    @torch.no_grad()
    def generate_chapter(self, prompt: str, max_length: int = 1000) -> str:
        cache_key = hashlib.md5(prompt.encode()).hexdigest()
        if cache_key in self.cache:
            return self.cache[cache_key]
            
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
        text = self.tokenizer.decode(outputs[0], skip_special_tokens=True)
        
        # Analyze and improve content
        plagiarism_score = self.analyzer.check_plagiarism(text)
        if plagiarism_score > 0.7:  # High similarity threshold
            text = self.regenerate_text(text)
            
        readability = self.analyzer.analyze_readability(text)
        if readability['flesch_score'] < 60:  # Too complex
            text = self.simplify_text(text)
            
        self.cache[cache_key] = text
        return text

class BookProject:
    def __init__(self, metadata: BookMetadata):
        self.metadata = metadata
        self.content = {}
        self.versions = []
        self.comments = []
        self.analytics = {}
        
    def save(self, path: str = "projects"):
        project_dir = Path(path) / self.metadata.id
        project_dir.mkdir(parents=True, exist_ok=True)
        
        with open(project_dir / "metadata.json", "w") as f:
            json.dump(self.metadata.__dict__, f)
            
        with open(project_dir / "content.json", "w") as f:
            json.dump(self.content, f)

def main():
    st.set_page_config(page_title="Professional Book Generator", layout="wide")
    
    # Initialize session state
    if 'projects' not in st.session_state:
        st.session_state.projects = {}
    
    # Sidebar navigation
    page = st.sidebar.selectbox("Navigation", ["New Project", "My Projects", "Settings"])
    
    if page == "New Project":
        show_new_project_page()
    elif page == "My Projects":
        show_projects_page()
    else:
        show_settings_page()

def show_new_project_page():
    st.title("AI Book Generator")
    
    with st.form("book_setup"):
        col1, col2 = st.columns(2)
        
        with col1:
            title = st.text_input("Book Title")
            author = st.text_input("Author Name")
            language = st.selectbox("Language", ["English", "Spanish", "French", "German"])
            
            genre = st.selectbox("Genre", [
                "Business & Leadership",
                "Self-Help",
                "Technology",
                "Fiction",
                "Education"
            ])
            
        with col2:
            target_audience = st.selectbox("Target Audience", [
                "General",
                "Professional",
                "Academic",
                "Children"
            ])
            
            complexity = st.slider("Content Complexity", 1, 5, 3)
            
            tone = st.multiselect("Tone", [
                "Professional",
                "Casual",
                "Academic",
                "Entertaining"
            ])
        
        advanced = st.expander("Advanced Options")
        with advanced:
            st.checkbox("Enable Version Control")
            st.checkbox("Auto-generate Images")
            st.checkbox("Include References")
            
        if st.form_submit_button("Create Project"):
            create_new_project(title, author, genre, language, target_audience, complexity, tone)

def show_projects_page():
    st.title("My Projects")
    
    for project_id, project in st.session_state.projects.items():
        with st.expander(project.metadata.title):
            st.write(f"Author: {project.metadata.author}")
            st.write(f"Created: {project.metadata.created_at}")
            
            if st.button("Generate", key=f"gen_{project_id}"):
                generate_book(project)
                
            if st.button("Export", key=f"exp_{project_id}"):
                export_book(project)

def show_settings_page():
    st.title("Settings")
    
    st.subheader("Model Settings")
    st.selectbox("Default Model", ["gpt2", "gpt2-medium"])
    st.slider("Generation Temperature", 0.0, 1.0, 0.7)
    
    st.subheader("Export Settings")
    st.checkbox("Include Table of Contents")
    st.checkbox("Include Cover Page")
    
    if st.button("Save Settings"):
        st.success("Settings saved!")

if __name__ == "__main__":
    main()