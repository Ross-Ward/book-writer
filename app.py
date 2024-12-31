import streamlit as st
import torch
from transformers import pipeline, AutoTokenizer, AutoModelForCausalLM
from fpdf import FPDF
import nltk
import spacy
from dataclasses import dataclass
from typing import Dict, List, Optional
from textblob import TextBlob
import pandas as pd
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
import hashlib
import json
import os
from datetime import datetime
from pathlib import Path
import uuid
from collections import defaultdict

# Download NLTK data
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

class TextSummarizer:
    def __init__(self):
        self.tokenizer = nltk.data.load('tokenizers/punkt/english.pickle')
    
    def summarize(self, text: str, sentences_count: int = 3) -> str:
        sentences = self.tokenizer.tokenize(text)
        # Simple extractive summarization using TextBlob sentiment
        scored_sentences = [(sent, TextBlob(sent).sentiment.polarity) for sent in sentences]
        sorted_sentences = sorted(scored_sentences, key=lambda x: abs(x[1]), reverse=True)
        summary = ' '.join(sent for sent, score in sorted_sentences[:sentences_count])
        return summary

class ContentAnalyzer:
    def __init__(self):
        self.vectorizer = TfidfVectorizer()
        self.summarizer = TextSummarizer()
    
    def analyze_text(self, text: str) -> Dict:
        return {
            'readability': self._analyze_readability(text),
            'sentiment': self._analyze_sentiment(text),
            'summary': self.summarizer.summarize(text)
        }

    def _analyze_readability(self, text: str) -> float:
        words = len(text.split())
        sentences = len(nltk.sent_tokenize(text))
        return 206.835 - 1.015 * (words/max(sentences, 1))

    def _analyze_sentiment(self, text: str) -> float:
        return TextBlob(text).sentiment.polarity

class ContentGenerator:
    def __init__(self):
        self.setup_model()
        self.analyzer = ContentAnalyzer()
        
    def setup_model(self):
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

def main():
    st.set_page_config(page_title="AI Book Generator", layout="wide")
    st.title("AI Book Generator")
    
    if 'step' not in st.session_state:
        st.session_state.step = 1

    with st.form("book_setup"):
        col1, col2 = st.columns(2)
        
        with col1:
            title = st.text_input("Book Title")
            author = st.text_input("Author Name")
            genre = st.selectbox("Genre", ["Fiction", "Non-Fiction", "Technical", "Academic"])
            target_length = st.select_slider("Length", ["Short", "Medium", "Long"])
        
        with col2:
            writing_style = st.selectbox("Style", ["Formal", "Casual", "Technical"])
            target_audience = st.selectbox("Audience", ["General", "Professional", "Academic"])
            complexity = st.slider("Complexity", 1, 5, 3)

        if st.form_submit_button("Generate Book"):
            with st.spinner("Generating content..."):
                generator = ContentGenerator()
                chapter = generator.generate_chapter(f"Write a chapter about {title}")
                st.write(chapter)
                
                analysis = ContentAnalyzer().analyze_text(chapter)
                st.write("Analysis:", analysis)

if __name__ == "__main__":
    main()