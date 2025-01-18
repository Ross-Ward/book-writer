import streamlit as st
from transformers import pipeline
from fpdf import FPDF
import nltk
from typing import Dict, List
import numpy as np
from datetime import datetime

# Download necessary NLTK data
nltk.download('punkt')

class BookGenerator:
    def __init__(self):
        self.generator = pipeline('text-generation', model='gpt2')

    def generate_chapter(self, title: str, style: str, length: int = 500) -> str:
        prompt = f"Chapter: {title}\nWriting style: {style}\n\nContent:"
        response = self.generator(prompt, max_length=length, num_return_sequences=1)[0]['generated_text']
        return response

    def analyze_text(self, text: str) -> Dict:
        sentences = nltk.sent_tokenize(text)
        words = text.split()
        
        return {
            'word_count': len(words),
            'sentence_count': len(sentences),
            'average_sentence_length': len(words) / len(sentences) if sentences else 0
        }

def create_pdf(title: str, author: str, chapters: List[Dict]) -> str:
    pdf = FPDF()
    pdf.add_page()
    
    # Title
    pdf.set_font("Arial", "B", 24)
    pdf.cell(0, 10, title, ln=True, align="C")
    
    # Author
    pdf.set_font("Arial", "I", 16)
    pdf.cell(0, 10, f"By {author}", ln=True, align="C")
    
    # Chapters
    for chapter in chapters:
        pdf.add_page()
        pdf.set_font("Arial", "B", 16)
        pdf.cell(0, 10, chapter['title'], ln=True)
        pdf.set_font("Arial", "", 12)
        pdf.multi_cell(0, 10, chapter['content'])
    
    filename = f"book_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf"
    pdf.output(filename)
    return filename

def main():
    st.title("AI Book Generator")
    
    with st.form("book_settings"):
        title = st.text_input("Book Title")
        author = st.text_input("Author Name")
        
        style = st.selectbox(
            "Writing Style",
            ["Formal", "Casual", "Technical", "Creative", "Academic"]
        )
        
        num_chapters = st.slider("Number of Chapters", 1, 5, 3)
        
        generate = st.form_submit_button("Generate Book")
        
        if generate and title and author:
            generator = BookGenerator()
            
            with st.spinner("Generating your book..."):
                chapters = []
                
                for i in range(num_chapters):
                    chapter_title = f"Chapter {i+1}"
                    content = generator.generate_chapter(chapter_title, style)
                    analysis = generator.analyze_text(content)
                    
                    chapters.append({
                        'title': chapter_title,
                        'content': content,
                        'analysis': analysis
                    })
                
                # Show preview
                st.success("Book generated successfully!")
                
                tabs = st.tabs(["Preview", "Analysis", "Download"])
                
                with tabs[0]:
                    for chapter in chapters:
                        st.subheader(chapter['title'])
                        st.write(chapter['content'])
                        st.markdown("---")
                
                with tabs[1]:
                    for i, chapter in enumerate(chapters):
                        st.subheader(f"Chapter {i+1} Analysis")
                        st.write(chapter['analysis'])
                
                with tabs[2]:
                    pdf_file = create_pdf(title, author, chapters)
                    with open(pdf_file, "rb") as f:
                        st.download_button(
                            "Download PDF",
                            f,
                            file_name=f"{title}.pdf",
                            mime="application/pdf"
                        )

if __name__ == "__main__":
    main()